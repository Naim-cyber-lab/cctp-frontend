import { useCallback, useEffect, useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, FileSearch, Pencil, Plus, Search } from "lucide-react";
import { apiFetch } from "../api/client";
import { leavesOf } from "../utils/ruleConditions";
import { HistoryCheck } from "./HistoryCheck";
import { LibDrawer } from "./LibDrawer";
import { QuestionForm, reloadCustomQuestions, useCustomQuestions } from "./FeasibilityCustomQuestions";
import { FeasibilityFieldDrawer, reloadOverrides } from "./FeasibilityFieldDrawer";
import { reloadSectionLayouts, useSectionLayouts } from "./FeasibilitySectionDrawer";
import { reloadSectionConfig, useSectionConfig } from "./FeasibilitySections";
import { DeletedSections, SectionRemoval } from "./FeasibilitySectionRemoval";
import "../library.css";
import "../framing-library.css";

const errorText = (reason) => reason?.detail?.message || reason?.message || "Action impossible.";
const send = (path, method, body) => apiFetch(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
const SECTIONS = "/feasibility-fields/section-config", QUESTIONS = "/feasibility-fields/custom-questions";
const IMPACT = { estimate: "Estimation", notice: "Notice", applicability: "Applicabilité", points: "Points à traiter" };
const MODULES = [["points", "Points à traiter"], ["estimate", "Estimation"], ["notice", "Notice"]], VERB = { ADDED: "ajoute", REMOVED: "retire", MODIFIED: "modifie" };
const TYPE = { select: "Choix unique", number: "Nombre", text: "Texte libre", date: "Date" };
const fold = (value) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const plural = (n, word) => `${n} ${word}${n > 1 ? "s" : ""}`;

function SectionSheet({ section, canEdit, onClose, onDone, onRemove }) {
  const [title, setTitle] = useState(section?.title || ""), [description, setDescription] = useState(section?.description || ""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const dirty = title !== (section?.title || "") || description !== (section?.description || "");
  const act = async (fn, note) => { setBusy(true); setError(""); try { await fn(); await reloadSectionConfig(null); onDone(note); } catch (reason) { setError(errorText(reason)); setBusy(false); } };
  const body = (hidden) => ({ scope: "agency", title: section && title.trim() === section.standardTitle ? "" : title.trim(), description: description.trim(), hidden });
  return <LibDrawer title={section ? section.title : "Nouvelle section"} onClose={onClose} dirty={canEdit && dirty} data-framing-section-sheet>
    {error && <p className="lib-error" role="alert">{error}</p>}
    <form className="lib-form" onSubmit={(event) => { event.preventDefault(); act(() => (section ? send(`${SECTIONS}/${section.key}`, "PUT", body(section.hidden)) : send(SECTIONS, "POST", body(false))), section ? "Section enregistrée." : "Section ajoutée."); }}>
      <label>Titre<input data-framing-section-title maxLength={120} value={title} disabled={!canEdit} onChange={(event) => setTitle(event.target.value)} /></label>
      <label>Description<textarea rows={3} maxLength={400} value={description} disabled={!canEdit} onChange={(event) => setDescription(event.target.value)} /></label>
      <p className="lib-hint">Utilisée dans vos prochains projets. Ceux déjà créés ne changent pas.</p>
      {canEdit && <div className="lib-actions"><button type="submit" className="lib-main" data-framing-section-save disabled={busy || !title.trim() || !dirty}>Enregistrer</button>
        {section && <button type="button" data-framing-section-hide disabled={busy || dirty} onClick={() => act(() => send(`${SECTIONS}/${section.key}`, "PUT", body(!section.hidden)), section.hidden ? "Section de nouveau affichée." : "Section masquée.")}>{section.hidden ? "Afficher la section" : "Masquer la section"}</button>}
        {section?.custom && <button type="button" data-framing-section-delete disabled={busy || dirty} onClick={onRemove}>Supprimer la section</button>}</div>}
    </form></LibDrawer>;
}

/** Les conséquences d'une question Standard, réponse par réponse, puis les règles qui la lisent. */
function Consequences({ question, canEdit, leaving, onClose, onEditRules, onOpenRules, onRemove }) {
  const answers = question.options.length ? question.options.filter((option) => !option.own).map((option) => [option.code, option.label]) : [["", "Dès qu’une réponse est saisie"]];
  const names = (module) => [...new Set(question.effects.filter((one) => one.module === module).map((one) => one.text.split(" : ")[0]))];
  return <LibDrawer title={question.label} onClose={onClose} data-framing-consequences={question.key}>
    {leaving && <section className="framing-leave" data-framing-remove-check><h3>Retirer cette question ?</h3>
      <p>Elle ne sera plus posée dans vos prochains projets. Les projets existants ne changent pas, et vous pourrez la remettre.</p>
      {question.effects.length + question.rules.length > 0 && <><p><b>Sans cette question, ces éléments ne suivront plus la réponse du projet :</b></p><ul>
        {MODULES.map(([id, title]) => names(id).length > 0 && <li key={id}>{title} : {names(id).slice(0, 6).join(", ")}{names(id).length > 6 ? ` et ${names(id).length - 6} autres` : ""}</li>)}
        {question.rules.length > 0 && <li>{plural(question.rules.length, "règle")} : {question.rules.map((rule) => rule.name).slice(0, 5).join(", ")}{question.rules.length > 5 ? "…" : ""}</li>}
        {question.documents && <li>Lecture des documents : une réponse trouvée ne sera plus montrée ici</li>}</ul>
        <p>Pour Calepin, la réponse restera « non connue » : il pourra donc encore demander une vérification sur ce sujet.</p></>}
      <div className="lib-actions"><button type="button" className="lib-main" data-framing-remove-confirm onClick={onRemove}>Retirer la question</button><button type="button" onClick={onClose}>Annuler</button></div></section>}
    {!question.info && <p className="lib-hint">Résultat obtenu en testant chaque réponse sur des projets d’essai, avec les règles publiées de votre agence.</p>}
    {question.info ? <section data-framing-uses><h3>Ce que Calepin fait de la réponse</h3>{question.uses.length ? <ul>{question.uses.map((use) => <li key={use.text}>{IMPACT[use.module]} : {use.text}</li>)}</ul> : <p className="lib-empty">Information seule : la réponse est gardée dans le projet.</p>}</section> : answers.map(([code, label]) => { const own = question.effects.filter((one) => one.answer === code); return <section key={code} className="framing-answer" data-framing-answer={code || "any"}><h3>{label}</h3>
      {own.length ? <dl>{MODULES.map(([id, title]) => { const rows = own.filter((one) => one.module === id); return rows.length > 0 && <div key={id} data-framing-effect={id}><dt>{title}</dt><dd><ul>{rows.map((row, index) => <li key={index}>{id === "notice" ? <>{row.nature === "REMOVED" ? "retire dans" : "écrit dans"} « {row.text.split(" : ")[0]} » : {row.text.split(" : ").slice(1).join(" : ")}</> : <>{VERB[row.nature]} {row.nature === "MODIFIED" ? row.text : `« ${row.text} »`}</>}{row.when && <small> ({row.when})</small>}</li>)}</ul></dd></div>; })}</dl> : <p className="lib-empty">Rien n’est ajouté.</p>}</section>; })}
    {!question.info && <section><h3>Règles qui lisent cette réponse</h3>{question.rules.length ? <ul className="lib-list">{question.rules.map((rule) => <li key={rule.id} data-framing-rule={rule.agency ? "agency" : "standard"}><div><b>{rule.name}</b> <span className={`lib-status ${rule.agency ? "is-ok" : ""}`}>{rule.agency ? "Mon agence" : "Standard Calepin"}</span><p>Si {rule.if}</p><p>{rule.then}</p></div></li>)}</ul> : <p className="lib-empty">Aucune règle : la réponse est reprise telle quelle.</p>}
      <div className="lib-actions">{canEdit && <button type="button" className="lib-main" data-framing-edit-rules onClick={onEditRules}>Modifier les conséquences</button>}<button type="button" data-framing-open-rules onClick={onOpenRules}>Voir toutes les règles</button></div></section>}
  </LibDrawer>;
}

/** Bibliothèque › Faisabilité › Cadrage : toutes les questions posées au début d'une étude. Aucune réponse d'un ancien projet n'y est reprise. */
export function FramingLibrary({ canEdit, check, onOpenRules }) {
  const config = useSectionConfig(null), sections = config?.sections, data = useCustomQuestions(null), layouts = useSectionLayouts(null);
  const [standard, setStandard] = useState(null), [rules, setRules] = useState([]), [query, setQuery] = useState(""), [kind, setKind] = useState("all"), [open, setOpen] = useState({});
  const [section, setSection] = useState(null), [removing, setRemoving] = useState(null), [question, setQuestion] = useState(null), [seen, setSeen] = useState(null), [field, setField] = useState(null), [note, setNote] = useState(""), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const load = useCallback(() => Promise.all([apiFetch("/feasibility-framing/questions"), apiFetch("/feasibility-rules")]).then(([all, found]) => { setStandard(all.questions); setRules(found.agency.filter((rule) => rule.status !== "ARCHIVED")); setError(""); }, (reason) => setError(errorText(reason))), []);
  useEffect(() => { load(); }, [load]);
  if (!sections || !data || !standard) return <p className="lib">{error || "Chargement…"}</p>;
  const linked = (id) => rules.filter((rule) => leavesOf(rule.conditions).some((one) => one.field === `cq:${id}`));
  const own = data.questions.map((row) => { const live = linked(row.id).filter((rule) => rule.status === "PUBLISHED"), actions = live.flatMap((rule) => rule.actions || []);
    return { ...row, key: row.id, custom: true, section: row.sectionId, shown: true, group: "", kindText: data.types.find((one) => one.value === row.answerType)?.label || "", options: (row.options || []).map((label) => ({ code: label, label })), draft: linked(row.id).length > live.length,
      impacts: [actions.some((one) => one.type === "ADD_COMPONENT") && "estimate", live.some((rule) => (rule.notice_wording || "").trim()) && "notice", actions.some((one) => !["ADD_COMPONENT", "ADD_PROJECT_INFO"].includes(one.type)) && "points"].filter(Boolean) }; });
  const all = [...standard, ...own], words = fold(query).split(/\s+/).filter(Boolean);
  const match = (row) => (kind === "all" || (kind === "agency") === Boolean(row.custom || row.customized || !row.shown)) && words.every((word) => fold([row.label, row.standardLabel, row.help, row.group, ...row.options.map((option) => option.label)].join(" ")).includes(word));
  const shown = all.filter(match), narrowed = words.length > 0 || kind !== "all";
  const closed = (text) => { setSection(null); setQuestion(null); setSeen(null); setNote(text); load(); };
  const run = async (work, text) => { setBusy(true); setError(""); try { await work(); closed(text); } catch (reason) { setSeen(null); setError(errorText(reason)); } finally { setBusy(false); } };
  const show = (row, visible) => run(async () => { await send(`/feasibility-framing/questions/${row.key}/shown`, "PUT", { shown: visible }); await Promise.all([reloadOverrides(null), reloadSectionLayouts(null)]); }, visible ? "Question remise dans vos prochains projets." : "Question retirée de vos prochains projets.");
  const restore = (row) => window.confirm(`Revenir au Standard Calepin pour « ${row.label} » ?\nVotre libellé, votre aide et vos changements de réponses seront retirés.`) && run(async () => { await send(`/feasibility-fields/${row.key}`, "DELETE"); await reloadOverrides(null); }, "Standard Calepin rétabli.");
  const archive = (row) => window.confirm(`Retirer la question « ${row.label} » de vos prochains projets ?\n${linked(row.id).length ? `${plural(linked(row.id).length, "règle")} ne se déclenchera plus : ${linked(row.id).map((rule) => rule.name).join(", ")}.\n` : ""}Les réponses déjà données sont conservées.`) && run(async () => { await send(`${QUESTIONS}/${row.id}`, "DELETE"); await reloadCustomQuestions(null); }, "Question retirée.");
  // ordre : questions de l'agence, ou questions principales des deux premières sections (mécanisme existant du cadrage)
  const peers = (row) => (row.custom ? own.filter((one) => one.section === row.section) : layouts?.catalog?.[row.standardSection]?.fields.some((one) => one.key === row.key) && row.section === row.standardSection ? standard.filter((one) => one.section === row.section && one.standardSection === row.section && layouts.catalog[row.section].fields.some((item) => item.key === one.key)) : []);
  const move = (row, delta) => run(async () => {
    const keys = peers(row).map((one) => one.key), at = keys.indexOf(row.key); [keys[at], keys[at + delta]] = [keys[at + delta], keys[at]];
    if (row.custom) { await send(`${QUESTIONS}/order`, "PUT", { order: keys }); await reloadCustomQuestions(null); return; }
    const saved = layouts.agencyLayouts?.[row.section]; await send(`/feasibility-fields/sections/${row.section}`, "PUT", { hidden: saved?.hidden || [], required: saved?.required || [], order: keys }); await reloadSectionLayouts(null);
  }, "Ordre enregistré.");
  const card = (row) => { const near = narrowed || !canEdit ? [] : peers(row), at = near.findIndex((one) => one.key === row.key), options = row.options.filter((option) => !option.hidden).map((option) => option.label);
    return <li key={row.key} className={`framing-card ${row.shown ? "" : "is-off"}`} data-framing-card={row.key} data-origin={row.custom ? "custom" : row.customized ? "customized" : "standard"}>
      <div className="framing-main"><b>{row.label}</b><p>{options.length ? options.join(" · ") : row.custom ? row.kindText : TYPE[row.kind]}</p>{row.help && <small>{row.help}</small>}
        <div className="framing-tags"><span className={`lib-status ${row.custom || row.customized ? "is-ok" : ""}`} data-framing-origin>{row.custom ? "Ajoutée par l’agence" : row.customized ? "Personnalisée par l’agence" : "Standard Calepin"}</span>{!row.shown && <span className="lib-status is-warn">Retirée</span>}{row.draft && <span className="lib-status is-warn">Règle en brouillon, sans effet</span>}
          {row.impacts.length ? <span data-framing-impacts>Agit sur : {row.impacts.map((id) => IMPACT[id]).join(", ")}</span> : <span data-framing-impacts>Information seule</span>}</div></div>
      <div className="framing-acts">{near.length > 1 && <span className="framing-order"><button type="button" className="lib-icon" data-framing-up aria-label={`Monter « ${row.label} »`} disabled={busy || at === 0} onClick={() => move(row, -1)}><ArrowUp size={16} /></button><button type="button" className="lib-icon" data-framing-down aria-label={`Descendre « ${row.label} »`} disabled={busy || at === near.length - 1} onClick={() => move(row, 1)}><ArrowDown size={16} /></button></span>}
        {row.custom ? <button type="button" data-framing-question={row.id} onClick={() => setQuestion(row)}>{canEdit ? <><Pencil size={15} /> Modifier la question</> : "Voir la question"}</button> : <>
          <button type="button" data-framing-see={row.key} onClick={() => setSeen({ row })}><FileSearch size={15} /> Voir les conséquences</button>
          {canEdit && (row.shown ? <><button type="button" data-framing-edit={row.key} onClick={() => setField({ row, tab: "question" })}><Pencil size={15} /> Modifier la question</button>{row.customized && <button type="button" data-framing-restore onClick={() => restore(row)}>Revenir au Standard</button>}{row.key !== "project_nature" && <button type="button" data-framing-remove={row.key} onClick={() => setSeen({ row, leaving: true })}>Retirer</button>}</> : <button type="button" className="lib-main" data-framing-show={row.key} disabled={busy} onClick={() => show(row, true)}>Remettre la question</button>)}</>}</div></li>; };
  return <section className="lib framing" data-framing-library>
    <HistoryCheck section="feasframing" start={check} onQuestion={canEdit ? (draft) => setQuestion({ sectionId: sections.find((one) => !one.hidden)?.key, draft }) : undefined} />
    <header className="framing-head"><h2>Questions du cadrage</h2>{canEdit && <div className="lib-actions"><button type="button" data-framing-add-section onClick={() => setSection({})}><Plus size={16} /> Ajouter une section</button><button type="button" className="lib-main" data-framing-add-question onClick={() => setQuestion({ sectionId: sections.find((one) => !one.hidden)?.key })}><Plus size={16} /> Ajouter une question</button></div>}</header>
    <div className="framing-tools"><label className="framing-search"><Search size={16} aria-hidden="true" /><input type="search" data-framing-search aria-label="Rechercher une question" placeholder="Rechercher une question ou une réponse" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
      <nav className="library-filters" aria-label="Origine des questions">{[["all", "Toutes"], ["standard", "Standard Calepin"], ["agency", "Personnalisées par l’agence"]].map(([id, label]) => <button key={id} type="button" className={kind === id ? "lib-main" : ""} data-framing-kind={id} aria-pressed={kind === id} onClick={() => setKind(id)}>{label}</button>)}</nav></div>
    {note && <p className="lib-done" role="status" data-framing-note>{note}</p>}{error && <p className="lib-error" role="alert">{error}</p>}
    {narrowed && !shown.length && <p className="lib-empty" data-framing-none>Aucune question ne correspond.</p>}
    {sections.map((one) => { const rows = shown.filter((row) => row.section === one.key), unfolded = narrowed || Boolean(open[one.key]), groups = [...new Set(rows.map((row) => row.group || ""))]; if (narrowed && !rows.length) return null;
      return <section key={one.key} className="framing-section" data-framing-section={one.key}>
        <header><button type="button" className="framing-fold" data-framing-fold aria-expanded={unfolded} disabled={narrowed} onClick={() => setOpen({ ...open, [one.key]: !unfolded })}><ChevronDown size={18} aria-hidden="true" /><span><b>{one.title}</b><small>{plural(rows.length, "question")}{one.custom ? " · Section ajoutée par l’agence" : one.origin === "agency" ? " · Section modifiée par l’agence" : ""}{one.hidden ? " · Masquée" : ""}</small></span></button>
          <button type="button" data-framing-section-open onClick={() => setSection(one)}>{canEdit ? "Modifier la section" : "Voir la section"}</button></header>
        {unfolded && <>{one.description && <p className="lib-hint">{one.description}</p>}{!rows.length && <p className="lib-empty">Aucune question dans cette section.</p>}
          {groups.map((group) => <div key={group}>{group && <h4>{group}</h4>}<ul>{rows.filter((row) => (row.group || "") === group).map(card)}</ul></div>)}</>}</section>; })}
    {section && <SectionSheet section={section.key ? section : null} canEdit={canEdit} onClose={() => setSection(null)} onDone={closed} onRemove={() => { setRemoving(section); setSection(null); }} />}
    {removing && <SectionRemoval section={removing} scope="agency" onClose={() => setRemoving(null)} onDone={async (text) => { setRemoving(null); await Promise.all([reloadSectionConfig(null), reloadCustomQuestions(null)]); closed(text); }} />}
    {canEdit && <DeletedSections rows={config.deleted?.agency} scope="agency" onDone={async (text) => { await Promise.all([reloadSectionConfig(null), reloadCustomQuestions(null)]); closed(text); }} onError={setError} />}
    {seen && <Consequences question={seen.row} leaving={seen.leaving} canEdit={canEdit} onClose={() => setSeen(null)} onOpenRules={onOpenRules} onEditRules={() => { setField({ row: seen.row, tab: "rules" }); setSeen(null); }} onRemove={() => show(seen.row, false)} />}
    {field && <FeasibilityFieldDrawer key={field.row.key} fieldKey={field.row.key} startTab={field.tab} definition={{ label: field.row.standardLabel, type: field.row.kind }} options={field.row.options.filter((option) => !option.own)} onClose={() => { setField(null); load(); }} />}
    {question && <LibDrawer title={question.id ? question.label : "Nouvelle question"} onClose={() => setQuestion(null)} dirty={canEdit && !question.id} data-framing-question-sheet>
      {question.id && <section><h3>Ce que la réponse déclenche</h3>{linked(question.id).length ? <ul className="lib-list">{linked(question.id).map((rule) => <li key={rule.rule_key}><div><b>{rule.name}</b><p>{rule.status === "PUBLISHED" ? "Règle publiée" : "Brouillon, pas encore appliqué"}</p></div></li>)}</ul> : <p className="lib-empty">Rien : la réponse renseigne seulement le projet.</p>}</section>}
      {question.draft?.label && <p className="lib-hint" data-framing-draft>Texte repris d’un ancien document. Rédigez-le en question : aucune valeur de l’ancien projet n’est reprise.</p>}
      {canEdit ? <QuestionForm sectionId={question.sectionId} projectId={null} types={data.types} initial={question.id ? data.questions.find((row) => row.id === question.id) : undefined} draft={question.id ? undefined : question.draft} chooseSection onDone={(text, saved) => { if (saved?.sectionId) setOpen({ ...open, [saved.sectionId]: true }); closed(text); }} onCancel={() => setQuestion(null)} /> : <p>{question.help || "Aucune aide renseignée."}</p>}
      {canEdit && question.id && <div className="lib-actions"><button type="button" data-framing-question-archive onClick={() => archive(question)}>Retirer cette question</button></div>}</LibDrawer>}
  </section>;
}

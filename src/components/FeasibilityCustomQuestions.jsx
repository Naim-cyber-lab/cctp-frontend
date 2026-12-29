import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "../api/client";
import { reloadSectionConfig, useSectionConfig } from "./FeasibilitySections";
import { FieldRuleEditor } from "./FeasibilityFieldRuleEditor";
import { reloadOverrides } from "./FeasibilityFieldDrawer";

const RULE_TYPES = ["yes_no", "yes_no_unknown", "single_choice", "dropdown", "multi_choice", "number", "amount_eur", "area_m2", "short_text", "long_text"];   // types utilisables comme condition d'une règle

const DRAFT_KEY = "cq:draft", NUMBER_TYPES = ["number", "amount_eur", "area_m2"], TEXT_TYPES = ["short_text", "long_text"];   // champ provisoire de la question en cours de saisie (avant sa création)

/** FEAS-CUSTOM-QUESTIONS-001 : questions ajoutées par l'agence (réutilisées dans tous ses projets) ou pour un seul projet, dans chaque section du cadrage.
 *  Elles n'ont aucun effet sur les règles tant qu'aucune règle ne s'y rattache : ce sont des informations de plus dans le questionnaire. */
let cache = null, cacheProject = null;
const reload = (projectId) => apiFetch(`/feasibility-fields/custom-questions${projectId ? `?cctp_id=${projectId}` : ""}`).then((data) => { cache = data; cacheProject = projectId || null; window.dispatchEvent(new CustomEvent("calepin:custom-questions")); return data; });
export const reloadCustomQuestions = reload;
export function useCustomQuestions(projectId) {
  const [data, setData] = useState(cacheProject === (projectId || null) ? cache : null);
  useEffect(() => {
    let alive = true;
    const sync = () => alive && cacheProject === (projectId || null) && setData(cache);
    const moved = () => reload(projectId).catch(() => {});
    window.addEventListener("calepin:custom-questions", sync); window.addEventListener("calepin:custom-questions-changed", moved);
    if (!cache || cacheProject !== (projectId || null)) reload(projectId).catch(() => {}); else setData(cache);
    return () => { alive = false; window.removeEventListener("calepin:custom-questions", sync); window.removeEventListener("calepin:custom-questions-changed", moved); };
  }, [projectId]);
  return data;
}

const CHOICE = ["single_choice", "dropdown", "multi_choice"];
const errorText = (reason) => reason?.detail?.message || reason?.message || "Action impossible.";

export function CustomAnswerInput({ question, value, disabled, onChange }) {
  const t = question.answerType, unknown = value === "UNKNOWN";
  const common = { disabled: disabled || unknown, "aria-label": question.label, "data-custom-answer": question.id };
  const set = (next) => onChange(next);
  let input;
  if (t === "short_text") input = <input {...common} maxLength={200} defaultValue={unknown ? "" : value ?? question.defaultValue} onBlur={(e) => set(e.target.value)} />;
  else if (t === "long_text") input = <textarea {...common} rows={3} defaultValue={unknown ? "" : value ?? question.defaultValue} onBlur={(e) => set(e.target.value)} />;
  else if (t === "number" || t === "amount_eur" || t === "area_m2") input = <input {...common} type="number" defaultValue={unknown ? "" : value ?? question.defaultValue} onBlur={(e) => set(e.target.value)} />;
  else if (t === "date") input = <input {...common} type="date" defaultValue={unknown ? "" : value ?? question.defaultValue} onBlur={(e) => set(e.target.value)} />;
  else if (t === "yes_no" || t === "yes_no_unknown") input = <select {...common} disabled={disabled} value={value ?? ""} onChange={(e) => set(e.target.value)}><option value="">—</option><option value="TRUE">Oui</option><option value="FALSE">Non</option>{t === "yes_no_unknown" && <option value="UNKNOWN">Non connu à ce stade</option>}</select>;
  else if (t === "single_choice") input = <span style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>{question.options.map((option) => <label key={option} className="inline-check"><input type="radio" name={`cq-${question.id}`} disabled={disabled || unknown} checked={value === option} onChange={() => set(option)} /> {option}</label>)}</span>;
  else if (t === "dropdown") input = <select {...common} value={unknown ? "" : value ?? question.defaultValue} onChange={(e) => set(e.target.value)}><option value="">—</option>{question.options.map((option) => <option key={option} value={option}>{option}</option>)}</select>;
  else input = <span style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>{question.options.map((option) => { const list = Array.isArray(value) ? value : []; return <label key={option} className="inline-check"><input type="checkbox" disabled={disabled || unknown} checked={list.includes(option)} onChange={(e) => set(e.target.checked ? [...list, option] : list.filter((x) => x !== option))} /> {option}</label>; })}</span>;
  return <>{input}{question.allowUnknown && t !== "yes_no_unknown" && <label className="inline-check" style={{ marginTop: 4 }}><input type="checkbox" disabled={disabled} checked={unknown} onChange={(e) => set(e.target.checked ? "UNKNOWN" : "")} /> Non connu à ce stade</label>}</>;
}

export function QuestionForm({ sectionId: initialSection, projectId, types, initial, onDone, onCancel, chooseSection = false, draft }) {
  const sections = useSectionConfig(projectId)?.sections || [], [sectionId, setSectionId] = useState(initialSection);
  const editing = Boolean(initial);
  const [label, setLabel] = useState(initial?.label || draft?.label || ""), [help, setHelp] = useState(initial?.help || draft?.help || ""), [type, setType] = useState(initial?.answerType || "short_text");
  const [options, setOptions] = useState((initial?.options || []).join("\n")), [required, setRequired] = useState(initial?.required || false), [allowUnknown, setAllowUnknown] = useState(initial?.allowUnknown ?? true);
  const [defaultValue, setDefaultValue] = useState(initial?.defaultValue || ""), [also, setAlso] = useState(true), [scope, setScope] = useState(projectId ? "project" : "agency"), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [purpose, setPurpose] = useState("info");   // « info » : renseigne le contexte seulement · « rule » : règle et impacts définis dans la foulée
  const canRule = RULE_TYPES.includes(type) && (editing ? String(initial?.scope || "agency").startsWith("agency") : scope === "agency");
  const [addRule, setAddRule] = useState(false);   // 1063 : une question déjà créée peut recevoir ses conséquences ensuite (même éditeur, même moteur)
  const wantsRule = !editing && purpose === "rule" && canRule;
  const body = { sectionId, label, help, answerType: type, options: options.split("\n").map((x) => x.trim()).filter(Boolean), required, allowUnknown, defaultValue, scope, cctpId: projectId || null, alsoThisProject: scope === "agency" && also };
  // Étape 2 « Règle et impacts » : saisie dans le même formulaire, SANS enregistrement intermédiaire. La question n'est créée qu'au moment où la règle est enregistrée
  // (la règle est alors rattachée à la vraie question) ; tant que rien n'est enregistré, « Annuler » ne laisse aucune trace.
  const [rulesData, setRulesData] = useState(null), createdRef = useRef(null);
  useEffect(() => { if (editing && addRule && !rulesData) apiFetch("/feasibility-rules").then(setRulesData).catch((reason) => setError(errorText(reason))); }, [editing, addRule, rulesData]);
  useEffect(() => { if (wantsRule && !rulesData) apiFetch("/feasibility-rules").then(setRulesData).catch((reason) => setError(errorText(reason))); }, [wantsRule, rulesData]);   // l'éditeur de règle s'affiche tout de suite, sous le choix « déclencher des conséquences »
  const create = async () => {
    if (createdRef.current) return createdRef.current;
    const result = await apiFetch("/feasibility-fields/custom-questions", { method: "POST", body: JSON.stringify(body) });
    await reload(projectId); createdRef.current = result; return result;
  };
  const save = async () => {
    setBusy(true); setError("");
    try { const result = editing ? await apiFetch(`/feasibility-fields/custom-questions/${initial.id}`, { method: "PUT", body: JSON.stringify(body) }) : await create(); if (editing) await reload(projectId); onDone(result.note, result.question, false); }
    catch (reason) { setError(errorText(reason)); } finally { setBusy(false); }
  };
  const draftField = { key: DRAFT_KEY, label: label.trim() || "Nouvelle question", custom: true, kind: NUMBER_TYPES.includes(type) ? "number" : TEXT_TYPES.includes(type) ? "text" : type === "multi_choice" ? "multi" : "enum",
    values: type === "yes_no" || type === "yes_no_unknown" ? [{ code: "TRUE", label: "Oui" }, { code: "FALSE", label: "Non" }, ...(type === "yes_no_unknown" ? [{ code: "UNKNOWN", label: "Non connu à ce stade" }] : [])] : CHOICE.includes(type) ? body.options.map((option) => ({ code: option, label: option })) : [] };
  const draftRules = rulesData ? { ...rulesData, vocabulary: { ...rulesData.vocabulary, fields: [...rulesData.vocabulary.fields.filter((f) => f.key !== DRAFT_KEY), draftField] } } : null;
  const createWithRule = async (rule) => {
    const { question } = await create();
    const rewrite = (key) => (key === DRAFT_KEY ? `cq:${question.id}` : key);
    return { ...rule, conditions: { ...rule.conditions, children: rule.conditions.children.map((c) => ({ ...c, field: rewrite(c.field) })) } };
  };
  const finishRule = () => { const result = createdRef.current; onDone("Question et règle enregistrées. La règle est dans Bibliothèque › Faisabilité › Règles de faisabilité.", result?.question, false); };
  return <section className="canon-card" data-custom-question-form style={{ display: "grid", gap: 8, border: "1px dashed #b9cfc2", borderRadius: 10, padding: 12 }}>
    <b>{editing ? "Modifier la question" : "Nouvelle question"}</b>
    <div style={{ display: "grid", gap: 8 }}>
    <label>Libellé<input data-custom-question-label maxLength={200} placeholder="Ex. Le site restera-t-il occupé pendant les travaux ?" value={label} onChange={(e) => setLabel(e.target.value)} /></label>
    <label>Description / aide <small className="muted">(facultative)</small><input data-custom-question-help maxLength={400} value={help} onChange={(e) => setHelp(e.target.value)} /></label>
    {(editing || chooseSection) && sections.length > 1 && <label>Section<select data-custom-question-section value={sectionId} onChange={(e) => setSectionId(e.target.value)}>{sections.map((s) => <option key={s.key} value={s.key}>{s.title}</option>)}</select></label>}
    <label>Type de réponse<select data-custom-question-type disabled={editing} value={type} onChange={(e) => setType(e.target.value)}>{types.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select>{editing && <small className="muted">Le type ne change pas après la création.</small>}</label>
    {CHOICE.includes(type) && <label>Choix de réponse <small className="muted">(un par ligne, dans l’ordre voulu)</small><textarea data-custom-question-options rows={4} value={options} onChange={(e) => setOptions(e.target.value)} placeholder={"bâtiment entièrement libéré\nmaintien partiel d’activité\nmaintien total d’activité"} /></label>}
    <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
      <label className="inline-check"><input type="checkbox" checked={required} onChange={(e) => setRequired(e.target.checked)} /> Obligatoire</label>
      {type !== "yes_no_unknown" && <label className="inline-check"><input type="checkbox" checked={allowUnknown} onChange={(e) => setAllowUnknown(e.target.checked)} /> Proposer « Non connu à ce stade »</label>}</div>
    {type !== "long_text" && <label>Valeur par défaut <small className="muted">(facultative)</small>{CHOICE.includes(type) ? <select value={defaultValue} onChange={(e) => setDefaultValue(e.target.value)}><option value="">Aucune</option>{body.options.map((option) => <option key={option} value={option}>{option}</option>)}</select> : <input maxLength={200} value={defaultValue} onChange={(e) => setDefaultValue(e.target.value)} />}</label>}
    {!editing && <fieldset data-custom-question-scope style={{ border: 0, padding: 0, margin: 0, display: "grid", gap: 4 }}><legend style={{ fontSize: 12 }}>Destination</legend>
      {projectId && <label className="inline-check"><input type="radio" name="cq-scope" checked={scope === "project"} onChange={() => setScope("project")} /> Ce projet — cette modification ne concernera que ce projet</label>}
      <label className="inline-check"><input type="radio" name="cq-scope" checked={scope === "agency"} onChange={() => setScope("agency")} /> Mon agence — cette modification deviendra votre standard et sera utilisée sur les prochains projets</label>
      {scope === "agency" && projectId && <label className="inline-check" data-custom-question-also style={{ marginLeft: 22 }}><input type="checkbox" checked={also} onChange={(e) => setAlso(e.target.checked)} /> Appliquer aussi à ce projet</label>}</fieldset>}
    {!editing && <fieldset data-custom-question-purpose style={{ border: "1px solid #dce5de", borderRadius: 8, padding: 8, margin: 0, display: "grid", gap: 4 }}><legend style={{ fontSize: 12 }}>À quoi sert cette question ?</legend>
      <label className="inline-check"><input type="radio" name="cq-purpose" data-custom-question-purpose-info checked={purpose === "info" || !canRule} onChange={() => setPurpose("info")} /> Cette question sert uniquement à renseigner le contexte du projet</label>
      <label className="inline-check" style={canRule ? undefined : { opacity: 0.6 }}><input type="radio" name="cq-purpose" data-custom-question-purpose-rule disabled={!canRule} checked={wantsRule} onChange={() => setPurpose("rule")} /> Selon la réponse, déclencher des conséquences : point à traiter, poste d’estimation, mention dans la Notice</label>
      {!canRule && <small className="muted" data-custom-question-purpose-hint>{scope !== "agency" ? "Les règles se rattachent aux questions de l’agence : choisissez « Mon agence » dans Destination pour en définir une." : "Les règles se rattachent aux questions à choix, oui/non, nombre ou texte court : ce type de réponse reste une information de plus dans le questionnaire."}</small>}
      {wantsRule && <small className="muted" data-custom-question-purpose-next>La règle se définit juste en dessous : « SI cette réponse… ALORS créer… ». La question et sa règle sont enregistrées ensemble, par un seul bouton.</small>}</fieldset>}
    {wantsRule && <div data-custom-question-rule-step style={{ display: "grid", gap: 8 }}>
      {!label.trim() || (CHOICE.includes(type) && body.options.length < 2)
        ? <small className="muted" data-custom-question-rule-wait>{!label.trim() ? "Renseignez le libellé de la question pour définir sa règle." : "Indiquez au moins deux choix de réponse (un par ligne) pour pouvoir écrire la règle."}</small>
        : draftRules ? <FieldRuleEditor key={JSON.stringify([type, body.options])} fieldKey={DRAFT_KEY} code="" rulesData={draftRules} rule={null} beforeSave={createWithRule} onDone={finishRule} onCancel={onCancel} /> : <small className="muted">Chargement de l’éditeur de règle…</small>}</div>}
    {editing && canRule && <div data-custom-question-add-rule style={{ display: "grid", gap: 8 }}>
      {!addRule ? <button type="button" className="secondary" style={{ justifySelf: "start" }} data-custom-question-add-rule-open onClick={() => setAddRule(true)}>Ajouter des conséquences selon la réponse</button>
        : rulesData ? <FieldRuleEditor fieldKey={`cq:${initial.id}`} code="" rulesData={rulesData} rule={null} onDone={() => { setAddRule(false); onDone("Règle enregistrée. Elle est dans Bibliothèque › Faisabilité › Règles de faisabilité.", initial, false); }} onCancel={() => setAddRule(false)} /> : <small className="muted">Chargement de l’éditeur de règle…</small>}</div>}
    </div>
    {error && <div className="err" role="alert" data-custom-question-error>{error}</div>}
    <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}><button type="button" className="link-button" onClick={onCancel}>Annuler</button>
      {wantsRule
        ? <button type="button" className="secondary" data-custom-question-save-only disabled={busy || !label.trim()} onClick={save}>Enregistrer comme question informative</button>
        : <button type="button" className="primary" data-custom-question-save disabled={busy || !label.trim()} onClick={save}>{editing ? "Enregistrer" : "Enregistrer la question"}</button>}</div>
  </section>;
}

/** FEAS-MODEL-001 : questions et sections ajoutées par l'agence après la création du projet : elles n'apparaissent pas tant que le projet ne les a pas adoptées. */
export function AdoptionNotice({ projectId, editable }) {
  const data = useCustomQuestions(projectId);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [snapshot, setSnapshot] = useState(null);
  // FEAS-MODEL-002 : la configuration d'agence (libellés, aides, sections, questions) est figée par projet ; on propose de la mettre à jour quand l'agence l'a modifiée depuis.
  useEffect(() => {
    if (!projectId) return undefined;
    let alive = true;
    const check = () => apiFetch(`/feasibility-fields/snapshot?cctp_id=${projectId}`).then((status) => alive && setSnapshot(status)).catch(() => {});
    check();
    const events = ["calepin:section-config", "calepin:custom-questions", "calepin:feas-overrides"];
    events.forEach((name) => window.addEventListener(name, check));
    return () => { alive = false; events.forEach((name) => window.removeEventListener(name, check)); };
  }, [projectId]);
  const refreshConfig = async () => {
    setBusy(true); setError("");
    try { await apiFetch(`/feasibility-fields/snapshot/refresh?cctp_id=${projectId}`, { method: "POST" }); await Promise.all([reload(projectId), reloadSectionConfig(projectId), reloadOverrides(projectId)]); setSnapshot({ ...(snapshot || {}), changed: false }); }
    catch (reason) { setError(errorText(reason)); } finally { setBusy(false); }
  };
  const configNotice = editable && projectId && snapshot?.changed
    ? <div data-snapshot-notice role="status" style={{ border: "1px solid #e4d9b8", background: "#fbf6e6", borderRadius: 10, padding: "8px 12px", margin: "0 0 8px", display: "grid", gap: 4 }}>
      <span>La configuration de votre agence (libellés, textes d’aide, sections, questions) a changé depuis l’ouverture de ce projet. <b>Ce projet garde la version d’origine</b>{snapshot.takenAt ? ` (du ${new Date(snapshot.takenAt).toLocaleDateString("fr-FR")})` : ""} : rien n’y change en silence.</span>
      <button type="button" className="secondary" data-snapshot-refresh disabled={busy} onClick={refreshConfig} style={{ justifySelf: "start" }}>Mettre à jour avec le standard de l’agence</button>
      {error && <div className="err" role="alert">{error}</div>}</div> : null;
  if (!editable || !projectId || !data?.notAdopted) return configNotice;
  const adopt = async () => { setBusy(true); setError(""); try { await apiFetch(`/feasibility-fields/adopt?cctp_id=${projectId}`, { method: "POST" }); await Promise.all([reload(projectId), reloadSectionConfig(projectId)]); } catch (reason) { setError(errorText(reason)); } finally { setBusy(false); } };
  return <>{configNotice}<div data-adoption-notice role="status" style={{ border: "1px solid #cfe0d5", background: "#eef5f0", borderRadius: 10, padding: "8px 12px", margin: "0 0 8px", display: "grid", gap: 4 }}>
    <span>Votre agence a ajouté {data.notAdopted} élément{data.notAdopted > 1 ? "s" : ""} (question{data.notAdopted > 1 ? "s" : ""} ou section{data.notAdopted > 1 ? "s" : ""}) après la création de ce projet. Ils ne sont pas affichés ici : ce projet reste tel qu’il était.</span>
    <button type="button" className="secondary" data-adoption-apply disabled={busy} onClick={adopt} style={{ justifySelf: "start" }}>Appliquer aussi à ce projet</button>
    {error && <div className="err" role="alert">{error}</div>}</div></>;
}

export function CustomQuestions({ sectionId, projectId, editable }) {
  const data = useCustomQuestions(projectId);
  const [form, setForm] = useState(null), [message, setMessage] = useState(""), [error, setError] = useState("");
  const [ruleFor, setRuleFor] = useState(null), [rulesData, setRulesData] = useState(null), [nextStep, setNextStep] = useState(null);
  const openRule = async (question) => { setError(""); try { setRulesData(await apiFetch("/feasibility-rules")); setRuleFor(question.id); } catch (reason) { setError(errorText(reason)); } };
  const questions = (data?.questions || []).filter((q) => q.sectionId === sectionId);
  const answer = useCallback(async (question, value) => {
    setError("");
    try { await apiFetch(`/feasibility-fields/custom-answers/${question.id}?cctp_id=${projectId}`, { method: "PUT", body: JSON.stringify({ value }) }); await reload(projectId); }
    catch (reason) { setError(errorText(reason)); }
  }, [projectId]);
  const reorder = async (question, delta) => {
    const ids = questions.map((q) => q.id), at = ids.indexOf(question.id); [ids[at], ids[at + delta]] = [ids[at + delta], ids[at]];
    try { await apiFetch("/feasibility-fields/custom-questions/order", { method: "PUT", body: JSON.stringify({ order: ids }) }); await reload(projectId); } catch (reason) { setError(errorText(reason)); }
  };
  const archive = async (question) => {
    if (!window.confirm(`Archiver la question « ${question.label} » ? Elle disparaîtra de l’écran ; les réponses déjà données sont conservées.`)) return;
    try { await apiFetch(`/feasibility-fields/custom-questions/${question.id}`, { method: "DELETE" }); await reload(projectId); setMessage("Question archivée."); } catch (reason) { setError(errorText(reason)); }
  };
  if (!data && !editable) return null;
  return <div data-custom-questions={sectionId} style={{ display: "grid", gap: 8, marginTop: 8 }}>
    {questions.map((question) => form?.id === question.id
      ? <QuestionForm key={question.id} sectionId={sectionId} projectId={projectId} types={data.types} initial={question} onDone={(note) => { setForm(null); setMessage(note); }} onCancel={() => setForm(null)} />
      : <div key={question.id} className="canon-custom-question" data-custom-question={question.id} style={{ display: "grid", gap: 4 }}>
        <span><b>{question.label}</b>{question.required && <span title="Obligatoire"> *</span>} <small className="muted" data-custom-question-origin>· {question.scope === "agency" ? "question de votre agence" : "question de ce projet"}</small></span>
        {question.help && <small className="muted">{question.help}</small>}
        <CustomAnswerInput question={question} value={data.answers?.[question.id]} disabled={!editable || !projectId} onChange={(value) => answer(question, value)} />
        {ruleFor === question.id && rulesData && <FieldRuleEditor fieldKey={`cq:${question.id}`} code={typeof data.answers?.[question.id] === "string" ? data.answers[question.id] : ""} rulesData={rulesData} rule={null} onDone={() => {}} onCancel={() => setRuleFor(null)} />}
        {editable && <span style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>{question.scope === "agency" && RULE_TYPES.includes(question.answerType) && <button type="button" className="link-button" data-custom-question-rule onClick={() => openRule(question)} title="Créer une règle qui se déclenche selon la réponse à cette question">Créer une règle</button>}<button type="button" className="link-button" data-custom-question-edit onClick={() => setForm(question)}>Modifier la question</button><button type="button" className="link-button" data-custom-question-archive onClick={() => archive(question)}>Archiver</button><button type="button" className="link-button" data-custom-question-up aria-label="Monter la question" disabled={questions.indexOf(question) === 0} onClick={() => reorder(question, -1)}>↑</button><button type="button" className="link-button" data-custom-question-down aria-label="Descendre la question" disabled={questions.indexOf(question) === questions.length - 1} onClick={() => reorder(question, 1)}>↓</button></span>}</div>)}
    {error && <div className="err" role="alert">{error}</div>}
    {message && <small className="muted" role="status" data-custom-question-note>{message}</small>}
    {nextStep && <section className="canon-card" data-custom-question-next style={{ display: "grid", gap: 6, border: "1px solid #cfe0d5", background: "#f4f9f5", borderRadius: 10, padding: 12 }}>
      <b>Question ajoutée : à quoi sert-elle ?</b>
      <span className="muted">Seule, « {nextStep.label} » renseigne le contexte du projet. Vous pouvez aussi lui associer une règle : selon la réponse, Calepin crée un point à traiter, une étude, un poste à l’estimation…</span>
      <span style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {nextStep.canRule && <button type="button" className="primary" data-custom-question-next-rule onClick={() => { const question = nextStep; setNextStep(null); openRule(question); }}>Ajouter une règle et un impact</button>}
        <button type="button" className="secondary" data-custom-question-next-info onClick={() => setNextStep(null)}>Cette question sert uniquement à renseigner le contexte</button></span>
      {!nextStep.canRule && <small className="muted">Les règles se rattachent aux questions de l’agence à choix, nombre ou texte court : cette question reste une information de plus dans le questionnaire.</small>}</section>}
    {form?.id === "new" ? <QuestionForm sectionId={sectionId} projectId={projectId} types={data?.types || []} onDone={(note, created, wantsRule) => { setForm(null); setMessage(note); if (created && wantsRule) openRule(created); }} onCancel={() => setForm(null)} />
      : editable && data && <button type="button" className="secondary" data-custom-question-add onClick={() => { setMessage(""); setForm({ id: "new" }); }} style={{ justifySelf: "start" }}>+ Ajouter une question</button>}
  </div>;
}

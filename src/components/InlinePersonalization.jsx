import { RuleForm } from "./RuleForm";
import { Fragment, useEffect, useRef, useState } from "react";
import { Pencil, SlidersHorizontal, X } from "lucide-react";
import { apiFetch, getQuestionnaireCatalog, listQuestionChanges, proposeQuestionChange } from "../api/client";
import { usePanelGuard } from "../hooks/usePanelGuard";
import { SaveWorkTemplateModal } from "./SaveWorkTemplateModal";
import { QuestionConsequencesPanel, QuestionRulesPanel, QuestionScopePanel, useQuestionConsequences } from "./QuestionConsequencesPanel";

/** Pattern transversal de personnalisation contextuelle (INLINE-PERSONALIZATION-CORE-01) : le crayon ✏️ signifie TOUJOURS « Personnaliser cet élément pour mon agence ».
 *  Modifier la valeur affichée agit sur ce projet ; le crayon change le comportement proposé sur les futurs projets (brouillon agence → impact → publication, dans la Bibliothèque). */
// icon : « pencil » (par défaut, partout) ; « settings » seulement là où un crayon voisin modifie déjà l’élément (1059 : liste des ouvrages du questionnaire). 1069 : ne jamais changer la valeur par défaut.
export function InlinePersonalizationTrigger({ onOpen, label = "Personnaliser pour mon agence", icon = "pencil" }) {
  // `data-hot` : survol réel du crayon (un bouton dans un <label> reçoit sinon :hover quand on survole tout le label).
  return <button type="button" className="inline-pencil" data-inline-personalize title={`${label} — modifie le modèle de votre agence, utilisé sur les prochains projets`} aria-label={label} onClick={(event) => { event.stopPropagation?.(); onOpen(event); }} onPointerDown={(event) => event.stopPropagation?.()} onPointerEnter={(event) => event.currentTarget.setAttribute("data-hot", "")} onPointerLeave={(event) => event.currentTarget.removeAttribute("data-hot")}>{icon === "settings" ? <SlidersHorizontal size={14} /> : <Pencil size={14} />}</button>;
}

export const openLibraryAt = (projectId, target) => window.dispatchEvent(new CustomEvent("calepin:open-library", { detail: { projectId, target } }));

const optionsOf = (value) => String(value || "").split(";").map((item) => item.trim()).filter(Boolean);

/** Édition complète d'une question depuis le questionnaire (libellé, réponses, obligatoire) : même moteur que la Bibliothèque (modification de l'agence), avec avertissement avant de retirer une réponse. */
function QuestionEditor({ questionId, info, onClose, projectId, workId, guard }) {
  const [tab, setTab] = useState("metier");   // 1026 : le clic sur une question ouvre d’abord son impact métier
  const [question, setQuestion] = useState(null), [standardQ, setStandardQ] = useState(null);
  const [label, setLabel] = useState(""), [answers, setAnswers] = useState([]), [required, setRequired] = useState(false), [scope, setScope] = useState("agency");
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [draftRule,setDraftRule]=useState(null);
  const [compare, setCompare] = useState(false), [tested, setTested] = useState(false);
  const consequences = useQuestionConsequences(projectId, questionId, workId);   // 1028 : une seule source pour Impact métier et Règles (vrais moteurs sur copie)
  useEffect(() => {
    apiFetch("/catalog/questionnaires/platrerie-06?standard=true").then((std) => setStandardQ((std.questions || []).find((item) => item.id === questionId) || null)).catch(() => {});
    Promise.all([getQuestionnaireCatalog(), listQuestionChanges().catch(() => [])]).then(([catalog, changes]) => {
      const base = (catalog.questions || []).find((item) => item.id === questionId);
      if (!base) { setError("Cette question n’est pas modifiable depuis le questionnaire."); return; }
      const current = changes.find((change) => change.questionId === questionId && change.kind === "question" && change.status === "validated");
      setQuestion({ ...base, customised: Boolean(current) });
      setLabel(current?.label || base.label || "");
      const labelMap = { ...(base.option_labels || {}), ...(current?.config?.option_labels || {}) }; setAnswers(optionsOf(current?.options || base.options).map((value) => ({ v: value, t: labelMap[value] || value })));
      setRequired(Boolean(current?.config?.required ?? base.required));
    }).catch((reason) => setError(reason?.message || "Impossible de charger la question."));
  }, [questionId]);
  if (!question) return error ? <div className="err" role="alert" data-question-editor-error>{error}</div> : <p className="muted">Chargement de la question…</p>;
  const choices = ["single", "multi", "multi_text"].includes(question.answer_type);
  const original = optionsOf(question.options);
  const added = answers.filter((a) => !a.v && a.t.trim()).map((a) => a.t.trim()), removed = original.filter((value) => !answers.some((a) => a.v === value));
  const labelMapNow = Object.fromEntries(answers.filter((a) => a.v && a.t.trim() && a.t.trim() !== a.v).map((a) => [a.v, a.t.trim()]));
  const renamed = Object.entries(labelMapNow).filter(([value, text]) => (question.option_labels || {})[value] !== text).concat(Object.entries(question.option_labels || {}).filter(([value]) => !(value in labelMapNow) && answers.some((a) => a.v === value)).map(([value]) => [value, value]));
  const labelChangedNow = label.trim() !== (question.label || "").trim();
  const move = (index, delta) => setAnswers((list) => { const next = [...list]; const to = index + delta; if (to < 0 || to >= next.length) return list; [next[index], next[to]] = [next[to], next[index]]; return next; });
  const remove = (index) => { if (!window.confirm(`Retirer la réponse « ${answers[index].t} » ?\n\nCette réponse peut être utilisée par des règles métier : sa suppression peut modifier le CCTP généré pour les futurs projets.`)) return; setAnswers((list) => list.filter((_, i) => i !== index)); };
  const restoreStandard = async () => {
    if (!standardQ || !window.confirm("Restaurer le Standard Calepin pour cette question ?\n\nLes futurs projets de votre agence utiliseront à nouveau le libellé et les réponses du Standard. L'historique des versions est conservé et les projets existants ne changent pas.")) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await proposeQuestionChange({ questionId, kind: "question", label: standardQ.label || "", options: standardQ.options || "", template: "", config: { operation: "update", option_labels: {}, answer_type: standardQ.answer_type, required: Boolean(standardQ.required), scope: standardQ.scope || "work", generation: standardQ.generation || { default: "", byAnswer: {} } } });
      setLabel(standardQ.label || ""); setAnswers(optionsOf(standardQ.options).map((value) => ({ v: value, t: value }))); setRequired(Boolean(standardQ.required)); setQuestion({ ...question, label: standardQ.label, options: standardQ.options, option_labels: {}, customised: false });
      window.dispatchEvent(new CustomEvent("calepin:question-changed")); setNotice("Standard Calepin restauré pour les futurs projets de votre agence. L’historique des versions est conservé.");
    } catch (reason) { setError(reason?.detail?.message || reason?.message || "Restauration impossible."); } finally { setBusy(false); }
  };
  const save = async () => {
    setBusy(true); setError(""); setNotice("");
    try {
      const labelChanged = label.trim() !== (question.label || "").trim(), optionsText = answers.map((item) => item.v || item.t.trim()).filter(Boolean).join(" ; "), optionsChanged = optionsText !== optionsOf(question.options).join(" ; "), labelsChanged = JSON.stringify(labelMapNow) !== JSON.stringify(question.option_labels || {});
      if (!labelChanged && !optionsChanged && !labelsChanged && required === Boolean(question.required)) { setError("Modifiez le libellé, les réponses ou le caractère obligatoire avant d’enregistrer."); return false; }
      await proposeQuestionChange({ questionId, kind: "question", label: labelChanged ? label.trim() : "", options: optionsChanged ? optionsText : "", template: "", config: { operation: "update", option_labels: labelMapNow, answer_type: question.answer_type, required, scope: question.scope || "work", generation: question.generation || { default: "", byAnswer: {} } } });
      window.dispatchEvent(new CustomEvent("calepin:question-changed")); setQuestion((current) => ({ ...current, label: label.trim() || current.label, options: optionsChanged ? optionsText : current.options, option_labels: labelMapNow, required, customised: true })); setNotice("Enregistré pour le standard de votre agence : les futurs projets utiliseront cette version, les projets existants restent inchangés.");
    } catch (reason) { setError(reason?.detail?.message || reason?.message || "Enregistrement impossible."); return false; } finally { setBusy(false); }
    return true;
  };
  const typeLabel = ({ single: "choix unique", multi: "choix multiples", multi_text: "choix multiples + texte", text: "texte court", textarea: "texte long", number: "nombre", boolean: "oui / non" })[question.answer_type] || question.answer_type;
  const changed = labelChangedNow || added.length > 0 || removed.length > 0 || renamed.length > 0 || required !== Boolean(question.required);
  if (guard) { guard.current.dirty = changed && scope === "agency"; guard.current.save = save; }
  const tab_ = (id, name) => <button key={id} type="button" role="tab" aria-selected={tab === id} className="qe-pill" data-question-tab={id} onClick={() => setTab(id)}>{name}</button>;
  const panels = {...consequences, close: onClose, edit:(module,rule)=> {
    setDraftRule({module, rule});
    setTimeout(() => document.querySelector("[data-question-body] .qe-form")?.scrollIntoView({ block: "start" }), 0);   // 1044 : le formulaire est sous les conséquences
  }};
  const ruleForm = (mode) => <RuleForm key={scope+questionId} mode={mode} {...{scope,questionId,projectId,draftRule,setDraftRule,consequences}} />;
  const editing = tab === "question" || tab === "answers";   // 1028 : Tester / Enregistrer / Comparer ne concernent que la modification de la question
  return <section data-question-editor style={{ display: "grid", gap: 8, gridTemplateRows: "auto auto 1fr auto", gridTemplateColumns: "minmax(0, 1fr)", minHeight: 0, minWidth: 0 }}>
    {/* CCTP-QEDIT-013/014 : badge + portée compacts ; les onglets sont visibles sans scroll */}
    <div data-question-head style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
      <span className={`canon-badge ${question.customised ? "agency" : ""}`} data-question-origin style={{ fontSize: 11 }}>{question.customised ? "Personnalisé agence" : "Standard Calepin"}</span>
      <span role="radiogroup" aria-label="Portée de la modification" className="inline-scope" data-question-scope style={{ display: "inline-flex", gap: 4 }}>
        <label data-question-scope-option="project" className="qe-pill" aria-checked={scope === "project"}><input type="radio" name="question-scope" checked={scope === "project"} onChange={() => {setDraftRule(null);setScope("project")}} style={{ display: "none" }} />Ce projet</label>
        <label data-question-scope-option="agency" className="qe-pill" aria-checked={scope === "agency"}><input type="radio" name="question-scope" checked={scope === "agency"} onChange={() => {setDraftRule(null);setScope("agency")}} style={{ display: "none" }} />Mon agence</label></span></div>
    <div role="tablist" className="inline-tabs" data-question-tabs style={{ display: "flex", flexWrap: "nowrap", overflowX: "auto", gap: 4, minWidth: 0 }}>{[["metier", "Impact métier"], ["question", "Question"], ["answers", "Réponses"], ["rules", "Règles"], ["impact", "Portée"]].map(([id, name]) => tab_(id, name))}</div>
    <div data-question-body style={{ minHeight: 0, minWidth: 0, overflowY: "auto", overflowX: "hidden", display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 8, alignContent: "start" }}>
      {scope === "project" && editing && <small className="muted" data-question-project-note>Pour ce projet, répondez directement dans le questionnaire : rien ne change pour les autres projets.</small>}
      {tab === "rules" && consequences.data && ruleForm("rules")}
      {tab === "metier" && <QuestionConsequencesPanel consequences={panels} onClose={onClose} custom={consequences.data && ruleForm("impact")} />}
      {tab === "question" && <div style={{ display: "grid", gap: 8 }}><label>Libellé<input data-question-label value={label} onChange={(event) => setLabel(event.target.value)} /></label>
        <label className="inline-check"><input type="checkbox" checked={required} onChange={(event) => setRequired(event.target.checked)} /> Réponse obligatoire</label>
        <small className="muted">Type de réponse : {typeLabel}</small></div>}
      {tab === "answers" && (choices ? <div style={{ display: "grid", gap: 4 }} data-question-answers>
        <small className="muted" data-question-canonical-note title="Vous changez le libellé affiché : la réponse elle-même (son identité) ne change pas, les règles et les projets existants continuent de fonctionner.">Modifiez directement un libellé : les règles et les réponses déjà données restent liées à la même réponse. <span aria-hidden="true">ⓘ</span></small>
        {answers.map((answer, index) => <div key={index} data-question-answer-row style={{ display: "flex", gap: 4, alignItems: "center" }}><input aria-label={`Réponse ${index + 1}`} data-question-answer-input data-answer-value={answer.v} value={answer.t} onChange={(event) => setAnswers((list) => list.map((item, i) => (i === index ? { ...item, t: event.target.value } : item)))} style={{ flex: 1 }} />
          <details className="row-menu" data-question-answer-menu style={{ position: "relative" }}><summary aria-label={`Actions sur la réponse ${index + 1}`} style={{ cursor: "pointer", listStyle: "none", padding: "2px 8px" }}>⋮</summary>
            <div role="menu" style={{ position: "absolute", right: 0, zIndex: 5, background: "#fff", border: "1px solid #cfd9d4", borderRadius: 8, padding: 4, display: "grid", minWidth: 130 }}>
              <button type="button" role="menuitem" className="link-button" disabled={index === 0} onClick={() => move(index, -1)}>Monter</button>
              <button type="button" role="menuitem" className="link-button" disabled={index === answers.length - 1} onClick={() => move(index, 1)}>Descendre</button>
              <button type="button" role="menuitem" className="link-button" onClick={() => remove(index)}>Supprimer</button></div></details></div>)}
        <button type="button" className="secondary" data-question-add-answer onClick={() => setAnswers((list) => [...list, { v: "", t: "" }])}>+ Ajouter une réponse</button></div> : <p className="muted">Cette question n’a pas de liste de réponses : la saisie est libre.</p>)}
      {tab === "rules" && <QuestionRulesPanel consequences={panels} />}
      {tab === "impact" && <div style={{ display: "grid", gap: 8 }}><QuestionScopePanel projectId={projectId} questionId={questionId} scope={scope} />
        {question.customised && standardQ && <button type="button" className="secondary" data-question-restore-standard disabled={busy} onClick={restoreStandard}>Restaurer le Standard Calepin</button>}</div>}
      {editing && <details data-question-compare open={compare} onToggle={(event) => setCompare(event.currentTarget.open)}><summary>Comparer avec le standard</summary>
        <p style={{ margin: "6px 0" }} data-question-versions><b>Standard</b> : {(standardQ || question).label}{optionsOf((standardQ || question).options).length ? ` (${optionsOf((standardQ || question).options).join(" / ")})` : ""}<br /><b>Agence</b> : {question.customised ? <>{question.label}{original.length ? ` (${original.map((value) => (question.option_labels || {})[value] || value).join(" / ")})` : ""}</> : "identique au standard"}</p></details>}
      {(tested || false) && scope === "agency" && changed && <section className="inline-preview" data-question-preview style={{ border: "1px solid #e2e6dd", borderRadius: 10, padding: 8 }}><b>Aperçu avant enregistrement</b>
        {labelChangedNow && <p style={{ margin: "4px 0" }}><small className="muted">AVANT</small> {question.label}<br /><small className="muted">APRÈS</small> {label}</p>}
        {added.length > 0 && <p style={{ margin: "4px 0" }}>Réponses ajoutées : {added.join(", ")}</p>}
        {renamed.length > 0 && <p style={{ margin: "4px 0" }} data-question-renamed>Réponses renommées : {renamed.map(([value, text]) => `${value} → ${text}`).join(", ")}</p>}
        {removed.length > 0 && <p style={{ margin: "4px 0" }}>Réponses retirées : {removed.join(", ")}</p>}
        {!labelChangedNow && added.length === 0 && removed.length === 0 && renamed.length === 0 && <p style={{ margin: "4px 0" }}>Caractère obligatoire : {required ? "oui" : "non"}</p>}
        <small className="muted">Les projets existants ne sont pas modifiés ; seuls les futurs projets utiliseront cette version.</small></section>}
      {error && <div className="err" role="alert" data-question-editor-error>{error}</div>}{notice && <p className="ok" role="status" data-question-editor-saved>{notice}</p>}
    </div>
    {/* CCTP-QEDIT-020 : un seul pied de page fixe, toujours visible */}
    <footer data-question-footer style={{ display: "flex", gap: 8, justifyContent: "flex-end", position: "sticky", bottom: 0, background: "var(--paper, #fff)", padding: "8px 0", borderTop: "1px solid #eef0ec" }}>
      <button type="button" className="qe-close" data-question-cancel onClick={() => onClose?.()}>{editing ? "Annuler" : "Fermer"}</button>
      {editing && <><button type="button" className="secondary" data-question-test disabled={!changed || scope !== "agency"} onClick={() => setTested(true)}>Tester</button>
      <button type="button" className="primary" data-question-save disabled={busy || scope !== "agency"} onClick={save}>Enregistrer</button></>}</footer>
  </section>;
}
/** 1028 : sans droit de personnalisation, l’impact métier reste lisible (même source que l’éditeur). */
function ReadOnlyQuestionImpact({ questionId, projectId, onClose, workId }) {
  const consequences = useQuestionConsequences(projectId, questionId, workId);
  return <QuestionConsequencesPanel consequences={consequences} onClose={onClose} />;
}
/** Drawer commun : élément actuel · pourquoi · Standard · version de l'agence · options · impact (avant/après sur ce projet) · brouillon · lien exact vers la Bibliothèque. */
/** Pour une question : la documentation (élément actuel, pourquoi, standard, agence, liens) reste disponible mais repliée — l'éditeur passe en premier (CCTP-QEDIT-013/022). */
function DocsWrap({ compact, children }) {
  return compact ? <details data-inline-details className="inline-details"><summary>Voir les détails</summary><div style={{ display: "grid", gap: 8, marginTop: 6 }}>{children}</div></details> : <>{children}</>;
}
/** DPGF-EDIT-UX-001/002/003 : panneau d'une ligne DPGF en langage métier. Trois questions : qu'est-ce que c'est ? pourquoi est-ce dans ma DPGF ? comment la chiffrer ?
 *  Le vocabulaire du moteur (ACCESSORY, ACC-05, « Traitement économique »…) n'apparaît que dans les détails techniques repliés. Mêmes options et mêmes API qu'avant. */
// PLANNING-TASK-GRANULARITY : niveau de découpage des activités, en langage métier (les valeurs envoyées au moteur ne changent pas).
const TASK_CHOICES = {
  ONCE_PER_PROJECT: ["Regrouper en une seule activité", "Une seule activité regroupant tous les éléments correspondants."],
  ONCE_PER_FAMILY: ["Une activité par famille d’ouvrage", "Les ouvrages d’une même famille sont regroupés (cloisons, doublages, plafonds…)."],
  ONCE_PER_WORK: ["Une activité par ouvrage", "Une activité distincte pour chaque ouvrage identifié dans le CCTP."],
  ONCE_PER_LOCATION: ["Une activité par localisation", "Des activités séparées selon les zones du projet (RDC, R+1…), si des localisations sont disponibles."],
  ONCE_PER_DPGF_LINE: ["Une activité par ligne DPGF", "Une activité pour chaque ligne DPGF correspondante."],
};
const DPGF_CHOICES = {
  INCLUDE_IN_MAIN: ["Incluse dans l’ouvrage principal", "Le prix de cette prestation est compris dans le prix de l’ouvrage auquel elle est associée."],
  CREATE_MAIN_LINE: ["Ligne séparée dans la DPGF", "Une ligne spécifique est créée, avec sa propre quantité et son propre prix."],
  CREATE_PLUS_VALUE: ["Plus-value", "La prestation apparaît comme un supplément appliqué à l’ouvrage principal."],
  CREATE_ACCESSORY_LINE: ["Prestation complémentaire", "Ligne complémentaire rattachée à l’ouvrage principal."],
  CREATE_OPTION_LINE: ["Option", "Proposée en option au maître d’ouvrage."],
  DISABLE_LINE: ["Ne pas créer de ligne", "Cette prestation n’apparaît pas dans la DPGF."],
};
const MAIN_CHOICES = ["INCLUDE_IN_MAIN", "CREATE_MAIN_LINE", "CREATE_PLUS_VALUE"];
const row = (info, label) => info.current.find((r) => r.label === label)?.value || "—";
function dpgfPreview(value, info) {
  const unit = row(info, "Unité"), quantity = row(info, "Quantité"), parent = row(info, "Rattachée à");
  if (value === "INCLUDE_IN_MAIN") return `Aucune ligne séparée : le prix est compris dans ${parent !== "—" ? parent : "l’ouvrage principal"}.`;
  if (value === "DISABLE_LINE") return "Aucune ligne dans la DPGF pour cette prestation.";
  const kind = value === "CREATE_PLUS_VALUE" ? "Plus-value — " : value === "CREATE_OPTION_LINE" ? "Option — " : "";
  return `${kind}${info.title} · Unité : ${unit} · Quantité : ${quantity.replace(/ \(saisie projet\)$/, "")}`;
}
/** DPGF-WHY-LINE-01 : « Pourquoi cette ligne existe ? » en langage métier : une phrase, les réponses du projet en liste, le détail question par question replié, jamais le code de l'ouvrage au premier niveau. */
function parseWhy(text) {
  const raw = String(text || "").trim();
  const body = raw.replace(/^Cette ligne est créée parce que,?\s*/i, "").replace(/^pour l[’']ouvrage\s*«[^»]*»\s*,?\s*/i, "");
  const pairs = body.split(/\s*;\s*/).map((part) => part.replace(/\s*(etc\.?|…)\s*$/i, "").trim()).filter(Boolean).map((part) => { const at = part.indexOf(" : "); return at > 0 ? { question: part.slice(0, at).trim(), answer: part.slice(at + 3).trim() } : null; }).filter(Boolean);
  return pairs;
}
function WhyLine({ why }) {
  const pairs = parseWhy(why?.text);
  if (!pairs.length) return <details data-inline-why><summary style={{ cursor: "pointer" }}>Pourquoi cette ligne existe ?</summary><p style={{ margin: "6px 0" }}>{String(why?.text || "").replace(/«\s*[A-Z]{2,5}-\d+\s*»/g, "").replace(/\s{2,}/g, " ")}</p></details>;
  return <section data-inline-why style={{ display: "grid", gap: 4 }}><b>Pourquoi cette ligne existe ?</b>
    <p style={{ margin: 0 }}>Cette prestation est créée car le questionnaire indique :</p>
    {/* DPGF-WHY-SOURCE-01 : la question et sa réponse sont visibles d'emblée (jamais une réponse isolée comme « Oui » sans sa question) ; au-delà de 4, le reste se déplie */}
    <ul data-inline-why-features data-inline-why-sources style={{ margin: 0, paddingLeft: 0, listStyle: "none", display: "grid", gap: 6 }}>{pairs.slice(0, 4).map((pair, index) => <li key={index} data-inline-why-source><b>{pair.question}</b><br /><span>{pair.answer}</span></li>)}</ul>
    {pairs.length > 4 && <details data-inline-why-more><summary style={{ cursor: "pointer", fontSize: 13 }}>Voir les {pairs.length - 4} autres réponses sources</summary><ul style={{ margin: "4px 0", paddingLeft: 0, listStyle: "none", display: "grid", gap: 6, fontSize: 13 }}>{pairs.slice(4).map((pair, index) => <li key={index}><b>{pair.question}</b><br /><span>{pair.answer}</span></li>)}</ul></details>}</section>;
}
function DpgfLineBody({ info, choice, setChoice, canEdit, onChoose, target, onViewWhy }) {
  const current = info.options.find((o) => o.current), currentName = current ? DPGF_CHOICES[current.value]?.[0] : null;
  const others = info.options.filter((o) => !MAIN_CHOICES.includes(o.value));
  const card = (o) => <label key={o.value} data-dpgf-choice={o.value} style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "2px 10px", padding: "10px 12px", border: `2px solid ${choice === o.value ? "#1f5a46" : "#dfe5df"}`, borderRadius: 12, cursor: "pointer", background: choice === o.value ? "#f1f7f3" : "#fff" }}>
    <input type="radio" name="inline-treatment" data-inline-option={o.value} checked={choice === o.value} onChange={() => onChoose(o.value)} style={{ marginTop: 3 }} />
    <span><b>{DPGF_CHOICES[o.value]?.[0] || o.label}</b>{o.current && <span className="canon-badge" style={{ fontSize: 11, marginLeft: 6 }}>Actuel</span>}<br /><small className="muted">{DPGF_CHOICES[o.value]?.[1]}</small>
      {choice === o.value && <small data-dpgf-mini-preview style={{ display: "block", marginTop: 6, padding: "6px 8px", background: "#fff", border: "1px dashed #b9c8bd", borderRadius: 8 }}>{dpgfPreview(o.value, info)}</small>}</span></label>;
  return <>
    <section data-inline-current style={{ display: "grid", gap: 4 }}>
      <b>Élément concerné</b>
      <span data-dpgf-current>Chiffrage actuel : <b>{currentName || "—"}</b></span>
      {/* DPGF-INFO-VS-EDIT-01 : la traçabilité vit dans le bouton ⓘ de la ligne ; ici, un simple lien y renvoie (aucune duplication). */}
      {onViewWhy ? <button type="button" className="link-button" data-inline-why-link onClick={onViewWhy} style={{ justifySelf: "start", padding: 0 }}>Voir pourquoi cette ligne existe</button> : <WhyLine why={info.why} />}</section>
    {canEdit && <section data-inline-options style={{ display: "grid", gap: 8 }}><b>Comment souhaitez-vous chiffrer cette prestation ?</b>
      {info.options.filter((o) => MAIN_CHOICES.includes(o.value)).map(card)}
      {others.length > 0 && <details data-dpgf-other-choices><summary style={{ cursor: "pointer" }}>Autres possibilités</summary><div style={{ display: "grid", gap: 8, marginTop: 8 }}>{others.map(card)}</div></details>}</section>}
    <section data-dpgf-params><b>Paramètres</b>
      <dl style={{ margin: "4px 0", display: "grid", gridTemplateColumns: "auto 1fr", gap: "2px 12px" }}><dt className="muted">Unité</dt><dd style={{ margin: 0 }}>{row(info, "Unité")}</dd><dt className="muted">Quantité</dt><dd style={{ margin: 0 }}>{row(info, "Quantité")}</dd><dt className="muted">Rattachement</dt><dd style={{ margin: 0 }}>{row(info, "Rattachée à")}</dd></dl>
      <details><summary style={{ cursor: "pointer", fontSize: 13 }}>Afficher les paramètres avancés</summary><dl style={{ margin: "4px 0", display: "grid", gridTemplateColumns: "auto 1fr", gap: "2px 12px" }}><dt className="muted">Localisation</dt><dd style={{ margin: 0 }}>{row(info, "Localisation")}</dd></dl></details></section>
    <section data-dpgf-scope style={{ background: "#f6f8f5", borderRadius: 10, padding: "8px 10px", fontSize: 13 }}><b>Appliquer à : Mon agence</b><br />Ce choix sera utilisé pour les prochains projets. Ce projet ne change pas.<br /><span className="muted" data-inline-price>{info.price?.note}</span></section>
    <details data-dpgf-technical><summary style={{ cursor: "pointer", fontSize: 13 }}>Détails techniques</summary><div style={{ display: "grid", gap: 6, marginTop: 6, fontSize: 13 }}>
      <section data-inline-standard><b>STANDARD CALEPIN</b><p style={{ margin: "2px 0" }}>{info.standard.text}</p></section>
      <section data-inline-agency><b>VERSION DE MON AGENCE</b>{info.agency ? <p style={{ margin: "2px 0" }}>{info.agency.name} — {info.agency.effectLabel} · {info.agency.status === "PUBLISHED" ? "publiée" : "brouillon"} (version {info.agency.version})</p> : <p className="muted" style={{ margin: "2px 0" }}>Aucune personnalisation : le Standard s’applique.</p>}</section>
      {info.why.rule && <small className="muted">Règle de génération : {info.why.rule}</small>}
      <small className="muted" data-inline-scope>{info.scopeNote}</small></div></details>
  </>;
}
/** Ouvrage du questionnaire : trois choix simples (modèle d’ouvrage, règles de génération, textes CCTP), sans exposer le moteur interne. */
function WorkBody({ info, target }) {
  const family = info.family ? ` de type ${info.family}` : "";
  const [modelOpen, setModelOpen] = useState(false);
  return <div data-inline-work style={{ display: "grid", gap: 10 }}>
    {modelOpen && <SaveWorkTemplateModal projectId={target.projectId} work={{ id: target.entityId, label: info.title, family: info.family, answers: { "Q-W01": info.title } }} onClose={() => setModelOpen(false)} />}
    <p style={{ margin: 0 }} data-inline-work-subtitle>Choisissez ce que Calepin devra réutiliser pour les prochains ouvrages{family}.</p>
    <small className="muted" data-inline-work-scope>Les modifications faites ici concernent le standard de votre agence pour les futurs projets. Les réponses de cet ouvrage se modifient directement dans le questionnaire.</small>
    {(info.links || []).map((link) => <section key={link.key || link.label} className="canon-card" data-inline-work-card={link.key} style={{ border: "1px solid #dde5df", borderRadius: 12, padding: "10px 12px", display: "grid", gap: 4 }}>
      <b>{link.title || link.label}</b><span className="muted" style={{ fontSize: 13 }}>{link.hint}</span>
      {link.summary && <small data-inline-work-summary>{link.summary}</small>}
      <div><button type="button" className="secondary" data-inline-link={link.label} onClick={() => (link.key === "model" ? setModelOpen(true) : openLibraryAt(target.projectId, { ...link.target, label: link.label }))}>{link.button || "Ouvrir"}</button></div></section>)}
    <details><summary style={{ cursor: "pointer", fontSize: 13 }}>ⓘ Comment fonctionne la personnalisation agence ?</summary><p className="muted" style={{ fontSize: 13 }}>Vos modèles, règles et textes sont enregistrés pour votre agence : ils servent de point de départ sur les prochains projets. Ce projet ne change pas tant que vous ne l’appliquez pas.</p></details>
  </div>;
}
export function InlinePersonalizationDrawer({ target, onClose, onViewCctp, onViewWhy }) {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState("");
  const [choice, setChoice] = useState("");
  const [preview, setPreview] = useState(null);
  const [saved, setSaved] = useState(null);
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  const [genMode, setGenMode] = useState("AUTOMATIC");   // PLANNING-TASK-MODE-01 : une activité ajoutée à la main part en « Manuellement uniquement »
  useEffect(() => {
    apiFetch("/personalization/resolve", { method: "POST", body: JSON.stringify(target) }).then((result) => { setInfo(result); setText(result.textInput?.initial || ""); setGenMode(/à la main|jamais automatiquement/i.test(String(result.why?.text || "")) ? "MANUAL" : "AUTOMATIC"); }).catch((e) => setError(e?.detail?.message || e.message || "Élément introuvable."));
  }, [target.entityId, target.projectId]);
  const run = async (fn) => { setBusy(true); setError(""); try { await fn(); return true; } catch (e) { setError(e?.detail?.message || e.message || "Action impossible."); return false; } finally { setBusy(false); } };
  const entityId = info?.entity?.entityId || target.entityId;
  const needsText = info?.textInput?.modes?.includes(choice);
  const change = { projectId: target.projectId, entityId, choice, lineKey: entityId, treatment: choice, text: needsText ? text : "" };
  const canEdit = info?.permissions?.canEdit;
  const saveDraft = () => run(async () => { const result = await apiFetch(info.actions.draft, { method: "POST", body: JSON.stringify(change) }); setSaved(result); setInfo({ ...info, libraryTarget: result.libraryTarget, agency: { name: result.rule.name, effectLabel: result.rule.effectLabel, status: "DRAFT", version: result.rule.version } }); });
  const isWork = target.entityType === "cctp_work", isQuestion = target.entityType === "question", isDpgf = target.entityType === "dpgf_line", isTask = target.entityType === "planning_task";
  // Une question garde sa propre saisie : elle la signale par `guard` à chaque affichage.
  const panel = useRef(null), guard = useRef({ dirty: false, save: null }), chosen = !isQuestion && Boolean(choice) && !saved, close = useRef(onClose); close.current = onClose;
  const { requestClose, dialog } = usePanelGuard({ node: panel, dirty: () => chosen || guard.current.dirty, onClose: () => close.current?.(), onSave: () => (guard.current.dirty ? guard.current.save() : info?.actions && !busy && !(needsText && !text.trim()) ? saveDraft() : false) });
  useEffect(() => { document.body.classList.add("inline-drawer-open"); return () => document.body.classList.remove("inline-drawer-open"); }, []);   // CCTP-QEDIT-021 : l'Assistant ne recouvre plus le drawer
  return <aside ref={panel} className="inline-drawer" role="dialog" aria-label="Personnalisation" data-inline-drawer style={{ position: "fixed", top: 0, right: 0, bottom: 0, width: "min(460px, 100vw)", background: "var(--paper, #fff)", boxShadow: "-4px 0 24px rgba(0,0,0,.18)", padding: 16, overflowY: "auto", zIndex: 60, display: "grid", gap: 10, alignContent: "start" }}>
    <header style={{ display: "flex", justifyContent: "space-between", alignItems: "start", gap: 8 }}>
      <div><small className="eyebrow" data-inline-heading>{canEdit === false ? "CONFIGURATION APPLIQUÉE" : info?.heading || "PERSONNALISER POUR MON AGENCE"}</small>{canEdit !== false && <span className="pl-scope is-agency" data-personalize-scope>Mon agence</span>}<h3 style={{ margin: "2px 0" }} data-inline-title>{isWork && info ? `Personnaliser « ${info.title} » pour mon agence` : info?.title || "…"}</h3></div>
      <button type="button" className="secondary" aria-label="Fermer" data-inline-close onClick={requestClose}><X size={14} /></button></header>{dialog}
    {false && <p className="muted" data-inline-question-subtitle style={{ margin: 0 }}>Personnaliser cette question — cette modification concerne le questionnaire de votre agence. Pour répondre à la question dans ce projet, utilisez directement le champ de réponse.</p>}
    {error && <div className="err" role="alert" data-inline-error>{error}</div>}
    {info && <>
      {isDpgf && <DpgfLineBody info={info} choice={choice} canEdit={canEdit} target={target} onViewWhy={onViewWhy} onChoose={(value) => { setChoice(value); setPreview(null); setSaved(null); }} />}
      {isWork && <WorkBody info={info} target={target} />}
      {!isDpgf && !isWork && <DocsWrap compact={isQuestion}>
      <section data-inline-current className="inline-summary" style={{ border: "1px solid #dde5df", borderRadius: 10, padding: "8px 12px", background: "#f8faf7" }}><b>Fonctionnement actuel</b><dl style={{ margin: "6px 0", display: "grid", gridTemplateColumns: "auto 1fr", gap: "2px 12px" }}>{info.current.map((row) => <Fragment key={row.label}><dt className="muted">{row.label}</dt><dd style={{ margin: 0 }}>{row.value}</dd></Fragment>)}</dl>
        <div data-inline-standard style={{ marginTop: 4 }}><small className="muted">Standard Calepin</small><div>{info.standard.text}</div></div>
        <div data-inline-agency style={{ marginTop: 4 }}><small className="muted">Mon agence</small>
          {info.agency ? <div>{info.agency.name} — {info.agency.effectLabel} · {info.agency.status === "PUBLISHED" ? "publiée" : "brouillon"} (version {info.agency.version})</div> : <div className="muted">Aucune personnalisation : le Standard s’applique.</div>}</div></section>
      <section data-inline-why><b>{target.entityType === "planning_task" ? "Pourquoi cette activité existe ?" : "Pourquoi Calepin fait cela ?"}</b><p style={{ margin: "4px 0" }}>{info.why.text}</p>
        {onViewCctp && <div><button type="button" className="link-button" data-inline-view-cctp onClick={onViewCctp}>Voir dans le CCTP</button></div>}
        {info.why.rule && <details data-inline-technical><summary className="muted">Détails techniques</summary><small className="muted">Règle de génération : {info.why.rule}</small></details>}</section>
      {info.links && <section data-inline-links><b>Que voulez-vous personnaliser ?</b><ul style={{ margin: "4px 0", paddingLeft: 0, listStyle: "none", display: "grid", gap: 6 }}>{info.links.map((link) => <li key={link.label}><button type="button" className="secondary" data-inline-link={link.label} onClick={() => openLibraryAt(target.projectId, { ...link.target, label: link.label })}>{link.label}</button> <small className="muted">{link.hint}</small></li>)}</ul></section>}
      {isQuestion && <p className="muted" data-inline-scope style={{ margin: 0 }}>{info.scopeNote}</p>}
      {isQuestion && <button type="button" className="link-button" data-inline-library onClick={() => openLibraryAt(target.projectId, info.libraryTarget)}>Voir dans la Bibliothèque</button>}
      </DocsWrap>}
      {canEdit && target.entityType === "question" && <QuestionEditor questionId={target.entityId} info={info} onClose={onClose} guard={guard} projectId={target.projectId} workId={target.workId} />}
      {!canEdit && info && target.entityType === "question" && <ReadOnlyQuestionImpact workId={target.workId} questionId={target.entityId} projectId={target.projectId} onClose={onClose} />}{/* 1026 : l’impact métier reste lisible sans droit de personnalisation */}
      {canEdit && isTask && <section data-inline-task-mode style={{ border: "1px solid #dde5df", borderRadius: 10, padding: "8px 12px", display: "grid", gap: 6 }}>
        {/* PLANNING-TASK-MODE-01 : d'abord « comment cette activité apparaît-elle ? » ; le découpage n'a de sens que si Calepin la crée */}
        <b>1. Comment « {info.title} » doit-elle apparaître dans le Planning ?</b>
        {[["AUTOMATIC", "Automatiquement", "Calepin crée l’activité lorsque les conditions correspondantes sont présentes (poste DPGF ou ouvrage du CCTP)."], ["SUGGESTED", "Proposée pour validation", "Calepin détecte l’activité et vous propose de l’ajouter. Pas encore disponible : le moteur ne sait créer ou ignorer que automatiquement."], ["MANUAL", "Manuellement uniquement", "L’activité n’est jamais créée ni proposée automatiquement : elle s’ajoute à la main depuis la bibliothèque du Planning."]].map(([id, title, text]) => <label key={id} className="inline-check" style={{ display: "block", opacity: id === "SUGGESTED" ? 0.55 : 1 }}><input type="radio" name="inline-task-mode" data-inline-task-mode-option={id} disabled={id === "SUGGESTED"} checked={genMode === id} onChange={() => { setGenMode(id); setPreview(null); setSaved(null); }} /> <b>{title}</b><small className="muted" style={{ display: "block", marginLeft: 22 }}>{text}</small></label>)}
        {genMode === "MANUAL" && <p className="muted" data-inline-task-manual style={{ margin: 0 }}>Cette activité restera disponible dans la bibliothèque du Planning et devra être ajoutée manuellement : il n’y a rien d’autre à régler ici (ni source, ni découpage).</p>}</section>}
      {canEdit && target.entityType !== "question" && !isDpgf && !(isTask && genMode === "MANUAL") && <section data-inline-options><b>{isTask ? `2. Si plusieurs éléments correspondent à « ${info.title} », comment les regrouper ?` : info.choiceLabel || "Que doit faire Calepin pour cet élément ?"}</b>
        {isTask && <p className="muted" style={{ margin: "2px 0 6px" }}>Calepin cherche les éléments du projet qui correspondent à cette activité (ouvrages du CCTP, lignes de la DPGF) puis crée une ou plusieurs activités selon ce choix. Le nombre réel d’activités s’affiche avec « Tester sur ce projet ».</p>}
        {isTask && <p data-inline-perimeter style={{ margin: "0 0 6px" }}><small className="muted">Activité concernée :</small> <b>{info.title}</b></p>}
        {info.options.map((o) => { const task = isTask ? TASK_CHOICES[o.value] : null; return <label key={o.value} className="inline-check" style={{ display: "block", border: "1px solid #dde5df", borderRadius: 8, padding: "6px 10px", marginBottom: 6, background: choice === o.value ? "#eef5f0" : "#fff" }}><input type="radio" name="inline-treatment" data-inline-option={o.value} checked={choice === o.value} onChange={() => { setChoice(o.value); setPreview(null); setSaved(null); }} /> <b>{task ? task[0] : o.label}</b>{o.current ? " (actuel)" : ""}{task && <small className="muted" style={{ display: "block", marginLeft: 22 }}>{task[1]}</small>}</label>; })}</section>}
      {canEdit && target.entityType !== "question" && info.textInput && needsText && <label data-inline-text style={{ display: "grid", gap: 4 }}>{info.textInput.label}<textarea rows={6} value={text} onChange={(e) => { setText(e.target.value); setPreview(null); setSaved(null); }} data-inline-text-input /></label>}
      {preview && <section data-inline-impact ref={(node) => node?.scrollIntoView?.({ behavior: "smooth", block: "nearest" })}><b>{isTask ? "Aperçu sur ce projet" : "Impact sur ce projet"}</b>{isTask && <p data-inline-preview-note style={{ margin: "2px 0", fontWeight: 600 }}>Ceci est un aperçu. Votre Planning n’a pas été modifié.</p>}
        <p style={{ margin: "4px 0" }}><b>AVANT</b> : {preview.before.join(" · ") || "—"}</p><p style={{ margin: "4px 0" }}><b>APRÈS</b> : {preview.after.join(" · ") || "—"}</p>
        <small className="muted">{preview.changed ? "Cette personnalisation changerait ce projet si vous l’appliquiez." : "Aucun changement sur ce projet."} {preview.note}</small></section>}
      {saved && <p className="ok" role="status" data-inline-saved>{saved.note}</p>}
      {isTask && <section data-inline-task-scope style={{ border: "1px solid #dde5df", borderRadius: 10, padding: "8px 12px" }}><b>Cette règle s’appliquera à : Mon agence</b><p className="muted" style={{ margin: "2px 0 0" }}>Elle sera utilisée pour générer les activités sur les futurs projets. <b>Le Planning actuel ne sera pas modifié automatiquement</b> : les activités déjà présentes (y compris celles ajoutées à la main) ne sont ni supprimées ni remplacées. Utilisez « Tester sur ce projet » pour voir ce que produirait cette règle ici.</p></section>}
      {!isQuestion && !isDpgf && !isWork && <><p className="muted" data-inline-scope style={{ margin: 0 }}>{info.scopeNote}</p>
      <p className="muted" data-inline-price style={{ margin: 0 }}>{info.price?.note}</p>
      {info.note && <p className="muted" data-inline-note style={{ margin: 0 }}>{info.note}</p>}</>}
      {isWork && <footer style={{ paddingTop: 4 }}><button type="button" className="link-button" data-inline-library onClick={() => openLibraryAt(target.projectId, info.libraryTarget)}>Gérer tous les modèles et règles dans la Bibliothèque →</button></footer>}
      {!isQuestion && !isWork && <footer style={{ display: "flex", gap: 8, flexWrap: "wrap", position: "sticky", bottom: 0, background: "var(--paper, #fff)", padding: "8px 0", alignItems: "center" }}>
        {isDpgf && <button type="button" className="link-button" data-inline-cancel onClick={requestClose}>Annuler</button>}
        {canEdit && info.actions && target.entityType !== "question" && <button type="button" className="secondary" data-inline-preview disabled={busy || !choice || (isTask && genMode === "MANUAL") || (needsText && !text.trim())} onClick={() => run(async () => setPreview(await apiFetch(info.actions.preview, { method: "POST", body: JSON.stringify(change) })))}>Tester sur ce projet</button>}
        {canEdit && info.actions && target.entityType !== "question" && <button type="button" className="primary" data-inline-draft disabled={busy || !choice || (isTask && genMode === "MANUAL") || (needsText && !text.trim())} onClick={saveDraft}>Enregistrer en brouillon</button>}
        <button type="button" className="link-button" data-inline-library onClick={() => openLibraryAt(target.projectId, info.libraryTarget)}>Voir dans la Bibliothèque</button></footer>}
      {!isQuestion && !isWork && <small className="muted">Brouillon agence → impact → validation → publication : la règle se publie dans {info.libraryTarget.label}.</small>}
    </>}
  </aside>;
}

/** Hôte unique des crayons des écrans qui n'ont pas leur propre drawer (questionnaire…) : écoute l'événement calepin:inline-personalize. Les activités du Planning sont gérées par leur page. */
export function InlinePersonalizationHost({ projectId, screen = "" }) {
  const [target, setTarget] = useState(null), [parked, setParked] = useState(false);
  // 1048 : pendant qu'on lit le passage du CCTP, la fenêtre reste montée mais invisible : saisies, onglet et défilement sont retrouvés au retour
  useEffect(() => {
    const on = (event) => { const action = event.detail?.action; if (action === "drop") { setTarget((current) => (parkedRef.current ? null : current)); setParked(false); } else setParked(action === "park"); };
    window.addEventListener("calepin:personalize-park", on); return () => window.removeEventListener("calepin:personalize-park", on);
  }, []);
  const parkedRef = useRef(false); parkedRef.current = parked;
  useEffect(() => { if (!parkedRef.current) setTarget(null); }, [screen]);   // changer d'écran ferme le panneau
  useEffect(() => { if (target) document.body.classList.toggle("inline-drawer-open", !parked); }, [target, parked]);
  useEffect(() => {
    const handler = (event) => { const detail = event.detail || {}; if (detail.entityType && detail.entityType !== "planning_task" && !detail.noHost) setParked(false), setTarget({ entityType: detail.entityType, entityId: detail.entityId, workId: detail.workId || null, projectId: detail.projectId || projectId }); };
    window.addEventListener("calepin:inline-personalize", handler);
    return () => window.removeEventListener("calepin:inline-personalize", handler);
  }, [projectId]);
  return target && target.projectId ? <div data-drawer-host inert={parked ? "" : undefined} style={parked ? { visibility: "hidden" } : undefined}><InlinePersonalizationDrawer key={`${target.entityType}:${target.entityId}`} target={target} onClose={() => { setParked(false); setTarget(null); }} /></div> : null;
}

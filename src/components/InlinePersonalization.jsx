import { Fragment, useEffect, useState } from "react";
import { Pencil, X } from "lucide-react";
import { apiFetch, getQuestionnaireCatalog, listQuestionChanges, proposeQuestionChange } from "../api/client";

/** Pattern transversal de personnalisation contextuelle (INLINE-PERSONALIZATION-CORE-01) : le crayon ✏️ signifie TOUJOURS « Personnaliser cet élément pour mon agence ».
 *  Modifier la valeur affichée agit sur ce projet ; le crayon change le comportement proposé sur les futurs projets (brouillon agence → impact → publication, dans la Bibliothèque). */
export function InlinePersonalizationTrigger({ onOpen, label = "Personnaliser pour mon agence" }) {
  return <button type="button" className="inline-pencil" data-inline-personalize title={label} aria-label={label} onClick={(event) => { event.stopPropagation?.(); onOpen(event); }} onPointerDown={(event) => event.stopPropagation?.()}><Pencil size={14} /></button>;
}

export const openLibraryAt = (projectId, target) => window.dispatchEvent(new CustomEvent("calepin:open-library", { detail: { projectId, target } }));

const optionsOf = (value) => String(value || "").split(";").map((item) => item.trim()).filter(Boolean);

/** Édition complète d'une question depuis le questionnaire (libellé, réponses, obligatoire) : même moteur que la Bibliothèque (modification de l'agence), avec avertissement avant de retirer une réponse. */
function QuestionEditor({ questionId, info }) {
  const [tab, setTab] = useState("question");
  const [question, setQuestion] = useState(null), [standardQ, setStandardQ] = useState(null);
  const [label, setLabel] = useState(""), [answers, setAnswers] = useState([]), [required, setRequired] = useState(false), [scope, setScope] = useState("agency");
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  useEffect(() => {
    apiFetch("/catalog/questionnaires/platrerie-06?standard=true").then((std) => setStandardQ((std.questions || []).find((item) => item.id === questionId) || null)).catch(() => {});
    Promise.all([getQuestionnaireCatalog(), listQuestionChanges().catch(() => [])]).then(([catalog, changes]) => {
      const base = (catalog.questions || []).find((item) => item.id === questionId);
      if (!base) { setError("Cette question n’est pas modifiable depuis le questionnaire."); return; }
      const current = changes.find((change) => change.questionId === questionId && change.kind === "question" && change.status === "validated");
      setQuestion({ ...base, customised: Boolean(current) });
      setLabel(current?.label || base.label || "");
      setAnswers(optionsOf(current?.options || base.options));
      setRequired(Boolean(current?.config?.required ?? base.required));
    }).catch((reason) => setError(reason?.message || "Impossible de charger la question."));
  }, [questionId]);
  if (!question) return error ? <div className="err" role="alert" data-question-editor-error>{error}</div> : <p className="muted">Chargement de la question…</p>;
  const choices = ["single", "multi", "multi_text"].includes(question.answer_type);
  const original = optionsOf(question.options);
  const added = answers.filter((a) => a.trim() && !original.includes(a)), removed = original.filter((a) => !answers.includes(a));
  const labelChangedNow = label.trim() !== (question.label || "").trim();
  const move = (index, delta) => setAnswers((list) => { const next = [...list]; const to = index + delta; if (to < 0 || to >= next.length) return list; [next[index], next[to]] = [next[to], next[index]]; return next; });
  const remove = (index) => { if (!window.confirm(`Retirer la réponse « ${answers[index]} » ?\n\nCette réponse peut être utilisée par des règles métier : sa suppression peut modifier le CCTP généré pour les futurs projets.`)) return; setAnswers((list) => list.filter((_, i) => i !== index)); };
  const restoreStandard = async () => {
    if (!standardQ || !window.confirm("Restaurer le Standard Calepin pour cette question ?\n\nLes futurs projets de votre agence utiliseront à nouveau le libellé et les réponses du Standard. L'historique des versions est conservé et les projets existants ne changent pas.")) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await proposeQuestionChange({ questionId, kind: "question", label: standardQ.label || "", options: standardQ.options || "", template: "", config: { operation: "update", answer_type: standardQ.answer_type, required: Boolean(standardQ.required), scope: standardQ.scope || "work", generation: standardQ.generation || { default: "", byAnswer: {} } } });
      setLabel(standardQ.label || ""); setAnswers(optionsOf(standardQ.options)); setRequired(Boolean(standardQ.required)); setQuestion({ ...question, label: standardQ.label, options: standardQ.options, customised: false });
      window.dispatchEvent(new CustomEvent("calepin:question-changed")); setNotice("Standard Calepin restauré pour les futurs projets de votre agence. L’historique des versions est conservé.");
    } catch (reason) { setError(reason?.detail?.message || reason?.message || "Restauration impossible."); } finally { setBusy(false); }
  };
  const save = async () => {
    setBusy(true); setError(""); setNotice("");
    try {
      const labelChanged = label.trim() !== (question.label || "").trim(), optionsText = answers.map((item) => item.trim()).filter(Boolean).join(" ; "), optionsChanged = optionsText !== optionsOf(question.options).join(" ; ");
      if (!labelChanged && !optionsChanged && required === Boolean(question.required)) { setError("Modifiez le libellé, les réponses ou le caractère obligatoire avant d’enregistrer."); return; }
      await proposeQuestionChange({ questionId, kind: "question", label: labelChanged ? label.trim() : "", options: optionsChanged ? optionsText : "", template: "", config: { operation: "update", answer_type: question.answer_type, required, scope: question.scope || "work", generation: question.generation || { default: "", byAnswer: {} } } });
      window.dispatchEvent(new CustomEvent("calepin:question-changed")); setQuestion((current) => ({ ...current, label: label.trim() || current.label, options: optionsChanged ? optionsText : current.options, required, customised: true })); setNotice("Enregistré pour le standard de votre agence : les futurs projets utiliseront cette version, les projets existants restent inchangés.");
    } catch (reason) { setError(reason?.detail?.message || reason?.message || "Enregistrement impossible."); } finally { setBusy(false); }
  };
  return <section data-question-editor style={{ display: "grid", gap: 10 }}>
    <fieldset className="inline-scope" data-question-scope style={{ border: "1px solid #e2e6dd", borderRadius: 10, padding: 8 }}><legend>Portée de la modification</legend>
      <label className="inline-check" style={{ display: "block" }}><input type="radio" name="question-scope" checked={scope === "project"} onChange={() => setScope("project")} /> Ce projet uniquement</label>
      <label className="inline-check" style={{ display: "block" }}><input type="radio" name="question-scope" checked={scope === "agency"} onChange={() => setScope("agency")} /> Standard de mon agence</label>
      {scope === "project" && <small className="muted">Pour ce projet, choisissez simplement la réponse dans le questionnaire : rien ne change pour les autres projets.</small>}</fieldset>
    <div role="tablist" className="inline-tabs" style={{ display: "flex", gap: 6 }}>{[["question", "Question"], ["answers", "Réponses"], ["rules", "Règles"], ["impact", "Impact"]].map(([id, name]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "primary" : "secondary"} data-question-tab={id} onClick={() => setTab(id)}>{name}</button>)}</div>
    {tab === "question" && <div style={{ display: "grid", gap: 8 }}><label>Libellé<input data-question-label value={label} onChange={(event) => setLabel(event.target.value)} /></label>
      <label className="inline-check"><input type="checkbox" checked={required} onChange={(event) => setRequired(event.target.checked)} /> Réponse obligatoire</label>
      <small className="muted">Type de réponse : {({ single: "choix unique", multi: "choix multiples", multi_text: "choix multiples + texte", text: "texte court", textarea: "texte long", number: "nombre", boolean: "oui / non" })[question.answer_type] || question.answer_type}</small></div>}
    {tab === "answers" && (choices ? <div style={{ display: "grid", gap: 6 }} data-question-answers>
      <small className="muted" data-question-canonical-note>Les réponses existantes gardent leur valeur : seules les nouvelles réponses sont modifiables, pour ne casser aucune règle qui s’appuie sur elles.</small>
      {answers.map((answer, index) => <div key={index} style={{ display: "flex", gap: 4 }}><input aria-label={`Réponse ${index + 1}`} readOnly={original.includes(answer)} value={answer} onChange={(event) => setAnswers((list) => list.map((item, i) => (i === index ? event.target.value : item)))} />
        <button type="button" className="secondary" aria-label="Monter" disabled={index === 0} onClick={() => move(index, -1)}>↑</button><button type="button" className="secondary" aria-label="Descendre" disabled={index === answers.length - 1} onClick={() => move(index, 1)}>↓</button>
        <button type="button" className="secondary" aria-label="Retirer" onClick={() => remove(index)}>🗑</button></div>)}
      <button type="button" className="secondary" data-question-add-answer onClick={() => setAnswers((list) => [...list, ""])}>+ Ajouter une réponse</button></div> : <p className="muted">Cette question n’a pas de liste de réponses : la saisie est libre.</p>)}
    {tab === "rules" && <div>{question.display_rule && <p style={{ margin: "4px 0" }} data-question-display-rule><b>Affichée si :</b> {typeof question.display_rule === "string" ? question.display_rule : JSON.stringify(question.display_rule)}</p>}{question.consequence && <p style={{ margin: "4px 0" }} data-question-consequence><b>Conséquence :</b> {typeof question.consequence === "string" ? question.consequence : JSON.stringify(question.consequence)}</p>}<p style={{ margin: "4px 0" }}>{info?.why?.text}</p>{info?.why?.rule && <small className="muted">Règle de génération : {info.why.rule}</small>}<p className="muted">{info?.standard?.text}</p></div>}
    {tab === "impact" && <div><dl style={{ margin: 0, display: "grid", gridTemplateColumns: "auto 1fr", gap: "2px 12px" }}>{(info?.current || []).map((row) => <Fragment key={row.label}><dt className="muted">{row.label}</dt><dd style={{ margin: 0 }}>{row.value}</dd></Fragment>)}</dl>
      <p style={{ margin: "6px 0" }} data-question-versions><b>Version Standard</b> : {(standardQ || question).label}{optionsOf((standardQ || question).options).length ? ` (${optionsOf((standardQ || question).options).join(" / ")})` : ""}<br /><b>Version agence</b> : {question.customised ? <>{question.label}{original.length ? ` (${original.join(" / ")})` : ""}</> : "aucune, le Standard s’applique"}</p>
      {question.customised && standardQ &&<button type="button" className="secondary" data-question-restore-standard disabled={busy} onClick={restoreStandard}>Restaurer le Standard Calepin</button>}
      <small className="muted">Les projets existants ne sont jamais modifiés.</small></div>}
    {scope === "agency" && (labelChangedNow || added.length > 0 || removed.length > 0 || required !== Boolean(question.required)) && <section className="inline-preview" data-question-preview style={{ border: "1px solid #e2e6dd", borderRadius: 10, padding: 8 }}><b>Aperçu avant enregistrement</b>
      {labelChangedNow && <p style={{ margin: "4px 0" }}><small className="muted">AVANT</small> {question.label}<br /><small className="muted">APRÈS</small> {label}</p>}
      {added.length > 0 && <p style={{ margin: "4px 0" }}>Réponses ajoutées : {added.join(", ")}</p>}
      {removed.length > 0 && <p style={{ margin: "4px 0" }}>Réponses retirées : {removed.join(", ")}</p>}
      <small className="muted">Les réponses existantes gardent leur valeur : les règles actuelles continuent de fonctionner. Les projets existants ne sont pas modifiés ; seuls les futurs projets utiliseront cette version.</small></section>}
    {error && <div className="err" role="alert" data-question-editor-error>{error}</div>}{notice && <p className="ok" role="status" data-question-editor-saved>{notice}</p>}
    {scope === "agency" && <button type="button" className="primary" data-question-save disabled={busy} onClick={save}>Enregistrer pour mon agence</button>}
  </section>;
}
/** Drawer commun : élément actuel · pourquoi · Standard · version de l'agence · options · impact (avant/après sur ce projet) · brouillon · lien exact vers la Bibliothèque. */
export function InlinePersonalizationDrawer({ target, onClose, onViewCctp }) {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState("");
  const [choice, setChoice] = useState("");
  const [preview, setPreview] = useState(null);
  const [saved, setSaved] = useState(null);
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  useEffect(() => {
    apiFetch("/personalization/resolve", { method: "POST", body: JSON.stringify(target) }).then((result) => { setInfo(result); setText(result.textInput?.initial || ""); }).catch((e) => setError(e?.detail?.message || e.message || "Élément introuvable."));
  }, [target.entityId, target.projectId]);
  const run = async (fn) => { setBusy(true); setError(""); try { await fn(); } catch (e) { setError(e?.detail?.message || e.message || "Action impossible."); } finally { setBusy(false); } };
  const entityId = info?.entity?.entityId || target.entityId;
  const needsText = info?.textInput?.modes?.includes(choice);
  const change = { projectId: target.projectId, entityId, choice, lineKey: entityId, treatment: choice, text: needsText ? text : "" };
  const canEdit = info?.permissions?.canEdit;
  return <aside className="inline-drawer" role="dialog" aria-label="Personnalisation" data-inline-drawer style={{ position: "fixed", top: 0, right: 0, bottom: 0, width: "min(460px, 100vw)", background: "var(--paper, #fff)", boxShadow: "-4px 0 24px rgba(0,0,0,.18)", padding: 16, overflowY: "auto", zIndex: 60, display: "grid", gap: 10, alignContent: "start" }}>
    <header style={{ display: "flex", justifyContent: "space-between", alignItems: "start", gap: 8 }}>
      <div><small className="eyebrow" data-inline-heading>{canEdit === false ? "CONFIGURATION APPLIQUÉE" : info?.heading || "PERSONNALISER POUR MON AGENCE"}</small><h3 style={{ margin: "2px 0" }} data-inline-title>{info?.title || "…"}</h3></div>
      <button type="button" className="secondary" aria-label="Fermer" data-inline-close onClick={onClose}><X size={14} /></button></header>
    {target.entityType === "question" && <p className="muted" data-inline-question-subtitle style={{ margin: 0 }}>Personnaliser cette question — cette modification concerne le questionnaire de votre agence. Pour répondre à la question dans ce projet, utilisez directement le champ de réponse.</p>}
    {error && <div className="err" role="alert" data-inline-error>{error}</div>}
    {info && <>
      <section data-inline-current><b>Élément actuel</b><dl style={{ margin: "4px 0", display: "grid", gridTemplateColumns: "auto 1fr", gap: "2px 12px" }}>{info.current.map((row) => <Fragment key={row.label}><dt className="muted">{row.label}</dt><dd style={{ margin: 0 }}>{row.value}</dd></Fragment>)}</dl></section>
      <section data-inline-why><b>Pourquoi Calepin fait cela ?</b><p style={{ margin: "4px 0" }}>{info.why.text}</p>
        {info.why.rule && <small className="muted">Règle de génération : {info.why.rule}</small>}
        {onViewCctp && <div><button type="button" className="link-button" data-inline-view-cctp onClick={onViewCctp}>Voir dans le CCTP</button></div>}</section>
      <section data-inline-standard><b>STANDARD CALEPIN</b><p style={{ margin: "4px 0" }}>{info.standard.text}</p></section>
      <section data-inline-agency><b>VERSION DE MON AGENCE</b>
        {info.agency ? <p style={{ margin: "4px 0" }}>{info.agency.name} — {info.agency.effectLabel} · {info.agency.status === "PUBLISHED" ? "publiée" : "brouillon"} (version {info.agency.version})</p> : <p className="muted" style={{ margin: "4px 0" }}>Aucune personnalisation : le Standard s’applique.</p>}</section>
      {info.links && <section data-inline-links><b>Que voulez-vous personnaliser ?</b><ul style={{ margin: "4px 0", paddingLeft: 0, listStyle: "none", display: "grid", gap: 6 }}>{info.links.map((link) => <li key={link.label}><button type="button" className="secondary" data-inline-link={link.label} onClick={() => openLibraryAt(target.projectId, { ...link.target, label: link.label })}>{link.label}</button> <small className="muted">{link.hint}</small></li>)}</ul></section>}
      {canEdit && target.entityType === "question" && <QuestionEditor questionId={target.entityId} info={info} />}
      {canEdit && target.entityType !== "question" && <section data-inline-options><b>{info.choiceLabel || "Que doit faire Calepin pour cet élément ?"}</b>
        {info.options.map((o) => <label key={o.value} className="inline-check" style={{ display: "block" }}><input type="radio" name="inline-treatment" data-inline-option={o.value} checked={choice === o.value} onChange={() => { setChoice(o.value); setPreview(null); setSaved(null); }} /> {o.label}{o.current ? " (actuel)" : ""}</label>)}</section>}
      {canEdit && target.entityType !== "question" && info.textInput && needsText && <label data-inline-text style={{ display: "grid", gap: 4 }}>{info.textInput.label}<textarea rows={6} value={text} onChange={(e) => { setText(e.target.value); setPreview(null); setSaved(null); }} data-inline-text-input /></label>}
      {preview && <section data-inline-impact><b>Impact sur ce projet</b>
        <p style={{ margin: "4px 0" }}><b>AVANT</b> : {preview.before.join(" · ") || "—"}</p><p style={{ margin: "4px 0" }}><b>APRÈS</b> : {preview.after.join(" · ") || "—"}</p>
        <small className="muted">{preview.changed ? "Cette personnalisation changerait ce projet si vous l’appliquiez." : "Aucun changement sur ce projet."} {preview.note}</small></section>}
      {saved && <p className="ok" role="status" data-inline-saved>{saved.note}</p>}
      <p className="muted" data-inline-scope style={{ margin: 0 }}>{info.scopeNote}</p>
      <p className="muted" data-inline-price style={{ margin: 0 }}>{info.price?.note}</p>
      {info.note && <p className="muted" data-inline-note style={{ margin: 0 }}>{info.note}</p>}
      <footer style={{ display: "flex", gap: 8, flexWrap: "wrap", position: "sticky", bottom: 0, background: "var(--paper, #fff)", padding: "8px 0" }}>
        {canEdit && info.actions && target.entityType !== "question" && <button type="button" className="secondary" data-inline-preview disabled={busy || !choice || (needsText && !text.trim())} onClick={() => run(async () => setPreview(await apiFetch(info.actions.preview, { method: "POST", body: JSON.stringify(change) })))}>Tester sur ce projet</button>}
        {canEdit && info.actions && target.entityType !== "question" && <button type="button" className="primary" data-inline-draft disabled={busy || !choice || (needsText && !text.trim())} onClick={() => run(async () => { const result = await apiFetch(info.actions.draft, { method: "POST", body: JSON.stringify(change) }); setSaved(result); setInfo({ ...info, libraryTarget: result.libraryTarget, agency: { name: result.rule.name, effectLabel: result.rule.effectLabel, status: "DRAFT", version: result.rule.version } }); })}>Enregistrer en brouillon</button>}
        <button type="button" className="link-button" data-inline-library onClick={() => openLibraryAt(target.projectId, info.libraryTarget)}>Voir dans la Bibliothèque</button></footer>
      <small className="muted">Brouillon agence → impact → validation → publication : la règle se publie dans {info.libraryTarget.label}.</small>
    </>}
  </aside>;
}

/** Hôte unique des crayons des écrans qui n'ont pas leur propre drawer (questionnaire…) : écoute l'événement calepin:inline-personalize. Les tâches du Planning sont gérées par leur page. */
export function InlinePersonalizationHost({ projectId }) {
  const [target, setTarget] = useState(null);
  useEffect(() => {
    const handler = (event) => { const detail = event.detail || {}; if (detail.entityType && detail.entityType !== "planning_task" && !detail.noHost) setTarget({ entityType: detail.entityType, entityId: detail.entityId, projectId: detail.projectId || projectId }); };
    window.addEventListener("calepin:inline-personalize", handler);
    return () => window.removeEventListener("calepin:inline-personalize", handler);
  }, [projectId]);
  return target && target.projectId ? <InlinePersonalizationDrawer key={`${target.entityType}:${target.entityId}`} target={target} onClose={() => setTarget(null)} /> : null;
}

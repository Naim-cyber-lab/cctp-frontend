import { useCallback, useEffect, useMemo, useState } from "react";
import { Archive, ArrowLeft, ChevronDown, Clock3, Copy, FileSearch, Pencil } from "lucide-react";
import { getQuestionnaireCatalog, getWorkTemplate, getWorkTemplateEligibility, previewDraftWork, previewWorkTemplate, setWorkTemplateText, updateWorkTemplate } from "../api/client";
import { chapters } from "../data/chapters";
import { AnswerField, EDITABLE, answerText } from "./AnswerField";
import { WorkCoverage, WorkTabs, WorkWriting, blockLines, joinPrescription, useWorkPreview } from "./WorkFidelity";
import { WorkSourceViewer } from "./WorkSourceViewer";
import "../library.css";

const PRESCRIPTIONS = "Q-CPL01";
const isFilled = (value) => !(value === null || value === undefined || (Array.isArray(value) ? !value.length : !String(value).trim()));
const day = (value) => new Date(value).toLocaleDateString("fr-FR");
export const sourceText = (row) => [row.title, row.article && `article ${row.article}`, row.page && `page ${row.page}`].filter(Boolean).join(", ");

function Fold({ title, count, children, id, onOpen, initial = false }) {
  const [open, setOpen] = useState(initial);
  return <details className="lib-fold" data-sheet-section={id} open={open} onToggle={(event) => { setOpen(event.currentTarget.open); if (event.currentTarget.open) onOpen?.(); }}><summary><b>{title}</b>{count !== undefined && <span>{count}</span>}<ChevronDown size={17} aria-hidden="true" /></summary>{open && <div>{children}</div>}</details>;
}

/** LIB-UX-03 : fiche d'un ouvrage de l'agence. Chaque modification crée une nouvelle version ; les projets déjà rédigés ne changent pas. */
export function WorkSheet({ id, startEditing = false, onBack, onChanged, onHistory, onDuplicate, onArchive, onRestore }) {
  const [item, setItem] = useState(null), [catalog, setCatalog] = useState(null), [projectOnly, setProjectOnly] = useState(new Set());
  const [edit, setEdit] = useState(null), [name, setName] = useState(null), [busy, setBusy] = useState(false), [error, setError] = useState(""), [done, setDone] = useState(""), [tab, setTab] = useState("answers"), [viewer, setViewer] = useState(null);
  const preview = useWorkPreview(() => previewWorkTemplate(id), `${item?.versionNumber}`, Boolean(item) && (tab === "writing" || tab === "prescriptions"));
  const [bulk, setBulk] = useState(startEditing ? {} : null);   // toutes les caractéristiques modifiables d'un coup
  const load = useCallback(() => getWorkTemplate(id).then(setItem), [id]);
  useEffect(() => {
    load().catch((reason) => setError(reason.message || "La fiche n’a pas pu être ouverte."));
    getQuestionnaireCatalog().then(setCatalog).catch(() => setError("Les questions du questionnaire n’ont pas pu être chargées."));
    getWorkTemplateEligibility("06").then((data) => setProjectOnly(new Set(data.projectSpecific || []))).catch(() => {});
  }, [load]);
  const questions = useMemo(() => new Map((catalog?.questions || []).map((question) => [question.id, question])), [catalog]);
  const answers = (item?.answers || []).filter((row) => isFilled(row.value)), have = new Map(answers.map((row) => [row.questionId, row]));
  const related = (item?.questionIds || []).map((one) => questions.get(one)).filter((question) => question && !have.has(question.id) && question.id !== "Q-W01" && EDITABLE.has(question.answer_type));
  const missing = related.filter((question) => !projectOnly.has(question.id) && question.id !== PRESCRIPTIONS), later = related.filter((question) => projectOnly.has(question.id));
  const editable = Boolean(item?.canManage) && item?.status === "ACTIVE";
  const changes = Object.entries(bulk || {}).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(have.get(key)?.value));
  const dirty = changes.length > 0 || Boolean(edit && JSON.stringify(edit.value) !== JSON.stringify(edit.before)) || (name !== null && name.trim() !== item?.name);
  useEffect(() => { if (!dirty) return undefined; const warn = (event) => { event.preventDefault(); event.returnValue = ""; }; window.addEventListener("beforeunload", warn); return () => window.removeEventListener("beforeunload", warn); }, [dirty]);
  const leave = () => { if (!dirty || window.confirm("Votre modification n’est pas enregistrée.\nQuitter sans enregistrer ?")) onBack(); };
  const start = (questionId, value) => { if (edit && JSON.stringify(edit.value) !== JSON.stringify(edit.before) && !window.confirm("Votre modification n’est pas enregistrée.\nContinuer sans l’enregistrer ?")) return; setDone(""); setEdit({ questionId, value: value ?? "", before: value ?? "" }); };
  const send = async (payload, message) => {
    setBusy(true); setError(""); setDone("");
    try { await updateWorkTemplate(id, payload); await load(); setEdit(null); setName(null); setDone(message); onChanged?.(); return true; } catch (reason) { setError(reason.message || "La modification n’a pas été enregistrée."); return false; } finally { setBusy(false); }
  };
  const store = (questionId, value) => {
    const label = questions.get(questionId)?.label || questionId;
    const rest = (item.answers || []).filter((row) => row.questionId !== questionId).map(({ questionId, value, metadata }) => ({ questionId, value, metadata }));   // la preuve d'une réponse corrigée à la main ne vaut plus
    const at = (item.answers || []).findIndex((row) => row.questionId === questionId);
    if (isFilled(value)) rest.splice(at < 0 ? rest.length : at, 0, { questionId, value });
    return send({ answers: rest, changeNote: `${isFilled(value) ? at < 0 ? "Ajout" : "Modification" : "Retrait"} : ${label}` }, "Enregistré. Les prochains projets utiliseront cette version.");
  };
  const storeAll = () => { const next = Object.fromEntries(changes); return send({ answers: (item.answers || []).map(({ questionId, value, metadata }) => (questionId in next ? { questionId, value: next[questionId] } : { questionId, value, metadata })).filter((row) => isFilled(row.value)), changeNote: `Modification de ${changes.length} réponse${changes.length > 1 ? "s" : ""}` }, "Enregistré. Les prochains projets utiliseront cette version.").then((ok) => ok && setBulk(null)); };
  const texts = item?.origin?.texts || {};
  const setText = async (block, body) => { await setWorkTemplateText(id, block, body); await load(); onChanged?.(); };
  const targets = (block) => (editable ? [{ id: "model", label: "Cet ouvrage seulement", note: "Une nouvelle version de l’ouvrage est créée. Vos autres ouvrages et vos projets déjà commencés ne changent pas.", saved: texts[block], done: "Enregistré pour cet ouvrage, dans une nouvelle version.",
    save: (mode, text) => setText(block, { mode, text }), reset: () => setText(block, { mode: "INHERIT" }),
    test: async (mode, text) => blockLines(await previewDraftWork({ name: item.name, workFamily: item.workFamily, answers: (item.answers || []).map(({ questionId, value }) => ({ questionId, value })), texts: { ...texts, [block]: { mode, text } } }), block) }] : null);
  const save = () => store(edit.questionId, edit.value);
  const editor = (question) => <div className="lib-editing"><AnswerField question={question} value={edit.value} onChange={(value) => setEdit({ ...edit, value })} disabled={busy} /><span><button type="button" className="lib-main" data-sheet-save disabled={busy || JSON.stringify(edit.value) === JSON.stringify(edit.before)} onClick={save}>{busy ? "Enregistrement…" : "Enregistrer"}</button><button type="button" onClick={() => setEdit(null)}>Annuler</button></span></div>;
  if (!item || !catalog) return <section className="lib" data-work-sheet><button type="button" className="lib-back" onClick={onBack}><ArrowLeft size={16} /> Mes ouvrages</button>{error ? <p className="lib-error" role="alert">{error}</p> : <p>Ouverture de la fiche…</p>}</section>;
  const prescriptions = have.get(PRESCRIPTIONS), origin = item.origin, proofs = answers.filter((row) => row.metadata?.proof?.excerpt);
  const openable = origin?.sources?.find((row) => row.type === "reference" && row.id);
  return <section className="lib" data-work-sheet={id}>
    <button type="button" className="lib-back" data-sheet-back onClick={leave}><ArrowLeft size={16} /> Mes ouvrages</button>
    <header className="lib-sheet-head"><div>
      <p>{chapters.find((one) => one.id === item.lotId)?.title}, {item.workFamily}</p>
      {name === null ? <h2 data-sheet-name>{item.name}{editable && <button type="button" className="lib-icon" data-sheet-rename aria-label="Renommer cet ouvrage" title="Renommer" onClick={() => setName(item.name)}><Pencil size={16} /></button>}</h2>
        : <form onSubmit={(event) => { event.preventDefault(); if (name.trim() && name.trim() !== item.name) send({ name: name.trim() }, "Nom enregistré."); }}><input autoFocus data-sheet-name-field aria-label="Nom de l’ouvrage" maxLength={160} value={name} onChange={(event) => setName(event.target.value)} /><button type="submit" className="lib-main" disabled={busy || !name.trim() || name.trim() === item.name}>Enregistrer</button><button type="button" onClick={() => setName(null)}>Annuler</button></form>}
      <p><span className={`lib-status ${item.status === "ACTIVE" ? "is-ok" : ""}`}>{item.status === "ACTIVE" ? "Validé" : "Archivé"}</span> Version {item.versionNumber}, modifiée le {day(item.updatedAt)}</p></div>
      <div className="lib-actions">{openable && <button type="button" data-sheet-view-source onClick={() => setViewer(openable)}><FileSearch size={15} /> Voir la source</button>}<button type="button" data-sheet-history onClick={() => onHistory(item)}><Clock3 size={15} /> Historique</button>{item.canManage && <><button type="button" disabled={busy} data-sheet-duplicate onClick={() => onDuplicate(item)}><Copy size={15} /> Dupliquer</button>{item.status === "ACTIVE" ? <button type="button" data-sheet-archive onClick={() => onArchive(item)}><Archive size={15} /> Archiver</button> : <button type="button" onClick={() => onRestore(item)}>Restaurer</button>}</>}</div></header>
    <div aria-live="polite">{done && <p className="lib-done" data-sheet-done>{done}</p>}</div>{error && <p className="lib-error" role="alert">{error}</p>}
    <WorkTabs label="Fiche de l’ouvrage" tab={tab} onTab={(next) => { if (edit && JSON.stringify(edit.value) !== JSON.stringify(edit.before) && !window.confirm("Votre modification n’est pas enregistrée.\nContinuer sans l’enregistrer ?")) return; setEdit(null); setTab(next); }} tabs={[["answers", "Caractéristiques"], ["prescriptions", "Prescriptions"], ["writing", "Aperçu CCTP"], ["source", "Source"]]} />
    {tab === "answers" && <>
    <div className="lib-sheet-head"><h3>Caractéristiques techniques</h3>{editable && (bulk ? <div className="lib-actions"><button type="button" className="lib-main" data-sheet-save-all disabled={busy || !changes.length} onClick={storeAll}>{busy ? "Enregistrement…" : "Enregistrer"}</button><button type="button" data-sheet-cancel-all disabled={busy} onClick={() => setBulk(null)}>Annuler</button></div> : <button type="button" data-sheet-edit-all onClick={() => { setEdit(null); setDone(""); setBulk({}); }}><Pencil size={15} /> Modifier</button>)}</div>
    {answers.some((row) => row.questionId !== PRESCRIPTIONS) ? <dl className="lib-table" data-sheet-answers>{answers.filter((row) => row.questionId !== PRESCRIPTIONS).map((row) => { const question = questions.get(row.questionId); return <div key={row.questionId} data-sheet-answer={row.questionId}><dt>{question?.label || row.questionId}</dt><dd>{editable && bulk && question && EDITABLE.has(question.answer_type) ? <div className="lib-editing"><AnswerField question={question} value={row.questionId in bulk ? bulk[row.questionId] : row.value} disabled={busy} onChange={(value) => setBulk({ ...bulk, [row.questionId]: value })} /></div> : edit?.questionId === row.questionId ? editor(question) : <><span>{answerText(row.value)}</span>{editable && question && EDITABLE.has(question.answer_type) && <button type="button" className="lib-icon" data-sheet-edit={row.questionId} aria-label={`Modifier : ${question.label}`} title="Modifier" onClick={() => start(row.questionId, row.value)}><Pencil size={15} /></button>}</>}</dd></div>; })}</dl>
      : <p className="lib-empty">Aucune caractéristique pour l’instant. Renseignez-les dans « Questions sans réponse ».</p>}
    <Fold id="missing" title="Questions sans réponse" count={missing.length}>
      <p className="lib-hint">Une question laissée vide sera posée dans chaque projet.</p>
      <ul className="lib-questions">{missing.map((question) => <li key={question.id} data-sheet-missing={question.id}><span>{question.label}</span>{edit?.questionId === question.id ? editor(question) : editable && <button type="button" onClick={() => start(question.id, question.answer_type === "multi" ? [] : "")}>Renseigner</button>}</li>)}</ul>
      {later.length > 0 && <details className="lib-later" data-sheet-project-questions><summary>{later.length} questions dépendent de chaque projet</summary><p>{later.map((question) => question.label).join(", ")}</p></details>}
    </Fold>
    </>}
    {tab === "prescriptions" && <div className="lib-panel" data-sheet-section="prescriptions"><h3>Prescriptions de cet ouvrage</h3>
      {edit?.questionId === PRESCRIPTIONS ? editor(questions.get(PRESCRIPTIONS)) : <>{prescriptions ? <p className="lib-text">{answerText(prescriptions.value)}</p> : <p className="lib-empty">Aucune prescription complémentaire.</p>}{editable && questions.has(PRESCRIPTIONS) && <button type="button" data-sheet-edit={PRESCRIPTIONS} onClick={() => start(PRESCRIPTIONS, prescriptions?.value)}>{prescriptions ? "Modifier" : "Ajouter une prescription"}</button>}</>}
      {origin?.text && <WorkCoverage state={preview} busy={busy} onAdd={editable ? (line) => store(PRESCRIPTIONS, joinPrescription(answerText(prescriptions?.value), line)) : null} />}
    </div>}
    {tab === "writing" && <WorkWriting state={preview} questions={questions} original={origin?.text} onSource={openable ? () => setViewer(openable) : null} texts={texts} targets={targets} onReset={editable ? (block) => setText(block, { mode: "INHERIT" }).catch((reason) => setError(reason.message)) : null} />}
    {tab === "source" && <div className="lib-panel" data-sheet-section="sources">
      {origin?.sources?.length ? <><ul className="lib-sources">{origin.sources.map((row, index) => <li key={index} data-sheet-source>{sourceText(row)}{row.type === "reference" && <button type="button" data-sheet-open-source onClick={() => setViewer(row)}><FileSearch size={15} /> Voir la source</button>}</li>)}</ul>{origin.project?.location && <p><b>Emplacement dans l’ancien projet, jamais repris :</b> {origin.project.location}</p>}</> : <p className="lib-empty">Cet ouvrage a été créé dans Calepin, sans document d’origine.</p>}
      {proofs.length > 0 && <dl className="lib-table is-proof">{proofs.map((row) => <div key={row.questionId}><dt>{questions.get(row.questionId)?.label || row.questionId}</dt><dd><span>« {row.metadata.proof.excerpt} »{row.metadata.proof.page ? `, page ${row.metadata.proof.page}` : ""}</span></dd></div>)}</dl>}
      {origin?.text && <><h4>Texte de l’ancien CCTP</h4><p className="lib-text is-old" data-sheet-original>{origin.text}</p></>}
    </div>}
    {viewer && <WorkSourceViewer source={viewer} name={item.name} text={origin?.text || ""} facts={proofs.map((row) => ({ id: row.questionId, label: questions.get(row.questionId)?.label || row.questionId, text: answerText(row.value), proof: row.metadata.proof }))} onClose={() => setViewer(null)} />}
  </section>;
}

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FolderOpen, Search, Trash2, Upload } from "lucide-react";
import { deleteReferenceCctp, getAgencyHistory, getQuestionnaireCatalog, ignoreHistoryWork, importWorkTemplates } from "../api/client";
import { droppedFiles, useReferenceImport } from "../hooks/useReferenceImport";
import { ImportProgress } from "./ImportProgress";
import { AnswerField, EDITABLE, answerText } from "./AnswerField";
import { modelEntry } from "./PastWorks";
import { sourceText } from "./WorkSheet";
import "../library.css";

const fold = (value) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const plural = (n, word, many = `${word}s`) => `${n} ${n > 1 ? many : word}`;
const day = (value) => new Date(value).toLocaleDateString("fr-FR");
const STATUS = { ready: "Analysé", processing: "Lecture en cours", failed: "Non lu" };
const LONG = new Set(["Q-CPL01", "Q-W06"]);
const PAGE = 20;

/** Une proposition lue dans un ancien CCTP : réponses, doutes à trancher, comparaison avec un modèle proche. Rien n'est enregistré sans clic. */
function WorkToCheck({ work, questions, canManage, busy, picked, onPick, onSave, onIgnore }) {
  const version = work.versions[0], near = work.near;
  const [values, setValues] = useState(null), [accepted, setAccepted] = useState([]), [refused, setRefused] = useState([]);
  const entry = () => {
    const base = modelEntry(work, version);
    const answers = base.answers.map((row) => (values && JSON.stringify(values[row.questionId]) !== JSON.stringify(row.value) ? { questionId: row.questionId, value: values[row.questionId] } : row)).filter((row) => answerText(row.value).trim());
    for (const row of version.toConfirm.filter((one) => accepted.includes(one.questionId))) {
      if (!answers.some((one) => one.questionId === row.questionId)) answers.push({ questionId: row.questionId, value: row.value, ...(row.proof ? { metadata: { proof: row.proof } } : {}) });
      for (const [questionId, value] of Object.entries(row.gates || {})) if (questions.has(questionId) && !answers.some((one) => one.questionId === questionId)) answers.push({ questionId, value });
    }
    return { ...base, answers };
  };
  const short = version.answers.filter((row) => !LONG.has(row.questionId)), long = version.answers.filter((row) => LONG.has(row.questionId)), doubts = version.toConfirm.filter((row) => !refused.includes(row.questionId));
  const left = doubts.filter((row) => !accepted.includes(row.questionId)).length;
  return <li className="lib-card" data-history-work={work.key}>
    <header>{canManage && !near && <input type="checkbox" aria-label={`Sélectionner ${work.name}`} data-history-pick checked={picked} onChange={onPick} />}
      <div><b>{work.name}</b><p>{work.familyLabel}, {plural(version.answers.length, "réponse récupérée", "réponses récupérées")}{left > 0 && `, ${plural(left, "information")} à vérifier`}</p><small data-history-source>{sourceText({ title: version.source.title, article: version.article, page: version.page })}{work.versions.length > 1 && `, et ${plural(work.versions.length - 1, "autre passage", "autres passages")}`}</small></div>
      {!near && <span className="lib-status is-new">Nouvel ouvrage</span>}</header>
    {near && <div className="lib-near" data-history-near><p><b>Vous avez déjà « {near.name} ».</b> {near.relation === "UNCERTAIN" ? "Calepin ne peut pas dire si c’est le même ouvrage." : "Cet ouvrage lui ressemble, avec des différences."}</p>
      {near.differences.length + near.missing.length > 0 && <div className="lib-scroll"><table><thead><tr><th scope="col">Caractéristique</th><th scope="col">Votre modèle</th><th scope="col">Nouveau document</th></tr></thead><tbody>{near.differences.map((row) => <tr key={row.topic}><th scope="row">{row.topic}</th><td>{row.a}</td><td><b>{row.b}</b></td></tr>)}{near.missing.map((topic) => <tr key={topic}><th scope="row">{topic}</th><td colSpan={2}>Précisé d’un seul côté</td></tr>)}</tbody></table></div>}</div>}
    <details><summary>Caractéristiques ({short.length})</summary><dl className="lib-table">{short.map((row) => { const question = questions.get(row.questionId); return <div key={row.questionId}><dt>{row.label}</dt><dd>{values && question && EDITABLE.has(question.answer_type) ? <AnswerField question={question} value={values[row.questionId]} onChange={(value) => setValues({ ...values, [row.questionId]: value })} /> : <span>{row.text}{row.proof?.page && <small>, page {row.proof.page}</small>}</span>}</dd></div>; })}</dl>
      {canManage && (values ? <button type="button" onClick={() => setValues(null)}>Annuler mes corrections</button> : <button type="button" data-history-correct onClick={() => setValues(Object.fromEntries(version.answers.map((row) => [row.questionId, row.value])))}>Corriger</button>)}</details>
    {doubts.length > 0 && <details open={left > 0} data-history-doubts><summary>À vérifier ({left})</summary><ul className="lib-questions">{doubts.map((row) => <li key={row.questionId}><span><b>{row.label} :</b> {row.text}{row.proof?.excerpt && <small>« {row.proof.excerpt} »{row.proof.page ? `, page ${row.proof.page}` : ""}</small>}</span>{canManage && (accepted.includes(row.questionId) ? <em>Confirmé</em> : <span className="lib-pair"><button type="button" onClick={() => setAccepted([...accepted, row.questionId])}>C’est exact</button><button type="button" onClick={() => setRefused([...refused, row.questionId])}>Écarter</button></span>)}</li>)}</ul><p className="lib-hint">Une information non confirmée n’est pas enregistrée.</p></details>}
    {long.length > 0 && <details><summary>Composition et prescriptions</summary>{long.map((row) => <p key={row.questionId} className="lib-text">{row.text}</p>)}</details>}
    {version.text && <details><summary>Texte d’origine</summary><p className="lib-text is-old">{version.text}</p></details>}
    {canManage && <footer>{near ? <><button type="button" className="lib-main" data-history-variant disabled={busy} onClick={() => onSave([{ ...entry(), decision: "other" }])}>Créer une variante</button><button type="button" data-history-complete disabled={busy} onClick={() => onSave([{ ...entry(), decision: "same", templateId: near.id }])}>Compléter mon modèle</button></> : <button type="button" className="lib-main" data-history-save disabled={busy} onClick={() => onSave([entry()])}>Enregistrer l’ouvrage</button>}<button type="button" data-history-ignore disabled={busy} onClick={onIgnore}>Ignorer</button></footer>}
    {near && canManage && <p className="lib-hint">Compléter ajoute seulement les réponses absentes. Vos réponses déjà validées ne changent pas.</p>}
  </li>;
}

/** LIB-UX-01 : point d'entrée unique des anciens documents de l'agence. */
export function AgencyHistory({ onOpenModel, onOpenPrices }) {
  const [data, setData] = useState(null), [catalog, setCatalog] = useState([]), [error, setError] = useState(""), [tab, setTab] = useState("documents"), [query, setQuery] = useState(""), [doc, setDoc] = useState(""), [family, setFamily] = useState("");
  const [picked, setPicked] = useState([]), [busy, setBusy] = useState(false), [report, setReport] = useState(null), [limit, setLimit] = useState(PAGE), [dragging, setDragging] = useState(false), [showIgnored, setShowIgnored] = useState(false);
  const files = useRef(null), folder = useRef(null), alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const load = useCallback(() => getAgencyHistory().then((value) => { if (alive.current) setData(value); return value; }, (reason) => { if (alive.current) setError(reason.message || "Vos documents n’ont pas pu être chargés."); }), []);
  useEffect(() => { load(); getQuestionnaireCatalog().then((value) => alive.current && setCatalog(value.questions || [])).catch(() => {}); }, [load]);
  const questions = useMemo(() => new Map(catalog.map((question) => [question.id, question])), [catalog]);
  const { rows, busy: importing, add, retry } = useReferenceImport({ onReady: load, onSettled: load });
  const send = async (selected) => { if (!selected.length) return; setError(""); setTab("documents"); const message = await add(selected); if (message && alive.current) setError(message); };
  const act = async (work, message) => { setBusy(true); setError(""); setReport(null); try { const result = await work(); await load(); if (alive.current) { setPicked([]); setReport(message(result)); } } catch (reason) { if (alive.current) setError(reason.message || "L’action n’a pas abouti."); } finally { if (alive.current) setBusy(false); } };
  const save = (works) => act(() => importWorkTemplates(works), (result) => ({ saved: result.saved, already: result.already.length, ask: result.ask.length }));
  const ignore = (work, ignored) => act(() => ignoreHistoryWork(work.key, [...new Set(work.versions.map((version) => version.source.id))], ignored), () => ({ text: ignored ? `« ${work.name} » est ignoré. Il reste dans le document.` : `« ${work.name} » est de nouveau à vérifier.` }));
  const remove = (item) => { if (window.confirm(`Supprimer définitivement « ${item.name} » ?\nLes ouvrages déjà enregistrés restent dans votre bibliothèque, mais le document ne pourra plus être rouvert.`)) act(() => deleteReferenceCctp(item.id), () => ({ text: `« ${item.name} » est supprimé.` })); };
  const works = data?.works || [], match = (text) => fold(query).split(/\s+/).filter(Boolean).every((word) => fold(text).includes(word));
  const fits = (work) => (!doc || work.versions.some((version) => version.source.id === doc)) && (!family || work.family === family) && match(`${work.name} ${work.familyLabel} ${work.versions.map((version) => `${version.source.title} ${version.text}`).join(" ")}`);
  const waiting = works.filter((work) => work.status === "TO_CHECK"), toCheck = waiting.filter(fits), saved = works.filter((work) => work.status === "SAVED").filter(fits), ignored = works.filter((work) => work.status === "IGNORED").filter(fits);
  const documents = (data?.documents || []).filter((item) => match(item.name)), prices = (data?.documents || []).filter((item) => item.kind === "PRICES" && match(item.name));
  const chosen = toCheck.filter((work) => picked.includes(work.key) && !work.near), easy = toCheck.filter((work) => !work.near);
  const open = (next, id = "") => { setTab(next); setDoc(id); setLimit(PAGE); };
  const drop = { onDragOver: (event) => { if ([...event.dataTransfer.types].includes("Files")) { event.preventDefault(); setDragging(true); } }, onDragLeave: (event) => { if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false); }, onDrop: (event) => { if (!event.dataTransfer.files.length) return; event.preventDefault(); setDragging(false); droppedFiles(event.dataTransfer).then(send); } };
  const importer = <div className="lib-actions"><button type="button" className="lib-main" data-history-import onClick={() => files.current.click()}><Upload size={16} /> Importer des documents</button><button type="button" onClick={() => folder.current.click()}><FolderOpen size={16} /> Importer un dossier</button></div>;
  if (!data) return <section className="lib" data-agency-history>{error ? <><p className="lib-error" role="alert">{error}</p><button type="button" onClick={() => { setError(""); load(); }}>Réessayer</button></> : <p>Chargement de vos documents…</p>}</section>;
  const empty = !data.documents.length && !rows.length;
  return <section className={`lib ${dragging ? "is-dragging" : ""}`} data-agency-history {...drop}>
    <input ref={files} hidden multiple type="file" accept=".pdf,.docx,.xlsx,.xlsm,.csv" data-history-files onChange={(event) => { send([...event.target.files]); event.target.value = ""; }} /><input ref={folder} hidden multiple type="file" webkitdirectory="" onChange={(event) => { send([...event.target.files]); event.target.value = ""; }} />
    <header className="lib-sheet-head"><div><h2>Documents historiques</h2><p>Importez vos anciens CCTP et vos bordereaux de prix Excel. Calepin y retrouve vos ouvrages et vos prix pour les réutiliser.</p></div>{!empty && importer}</header>
    {error && <p className="lib-error" role="alert">{error}</p>}
    <div aria-live="polite">{report && <p className="lib-done" data-history-report>{report.text || [report.saved.length > 0 && `${plural(report.saved.length, "ouvrage enregistré", "ouvrages enregistrés")} dans CCTP, Mes ouvrages.`, report.already > 0 && `${plural(report.already, "ouvrage était", "ouvrages étaient")} déjà dans votre bibliothèque : la source a été ajoutée.`, report.ask > 0 && `${plural(report.ask, "ouvrage ressemble", "ouvrages ressemblent")} à un modèle existant : choisissez dans la liste.`].filter(Boolean).join(" ")} {report.saved?.length > 0 && <button type="button" data-history-see onClick={() => onOpenModel(report.saved[0])}>Voir l’ouvrage</button>}</p>}</div>
    {rows.length > 0 && <ImportProgress rows={rows} busy={importing} onRetry={retry} quiet />}
    {empty ? <div className="lib-first" data-history-empty><h3>Retrouvez votre savoir-faire dans Calepin</h3><p>Déposez ici vos anciens CCTP (PDF ou Word) et vos prix (Excel ou CSV). Vous vérifiez chaque ouvrage avant de l’enregistrer.</p>{importer}</div> : <>
      <ul className="lib-counts" data-history-counts><li><b>{data.totals.documents}</b> {data.totals.documents > 1 ? "documents importés" : "document importé"}</li><li><b>{data.totals.toCheck}</b> {data.totals.toCheck > 1 ? "ouvrages à vérifier" : "ouvrage à vérifier"}</li><li><b>{data.totals.models}</b> {data.totals.models > 1 ? "ouvrages enregistrés" : "ouvrage enregistré"}</li><li><b>{data.totals.prices}</b> {data.totals.prices > 1 ? "références de prix" : "référence de prix"}</li></ul>
      <div className="lib-tabs" role="tablist" aria-label="Documents historiques">{[["documents", "Documents"], ["check", `À vérifier (${waiting.length})`], ["saved", "Éléments enregistrés"]].map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={tab === key} data-history-tab={key} onClick={() => open(key)}>{label}</button>)}</div>
      <div className="lib-filters"><label className="lib-search"><Search size={16} aria-hidden="true" /><input type="search" data-history-search aria-label="Rechercher" placeholder={tab === "documents" ? "Rechercher un document" : "Rechercher un ouvrage"} value={query} onChange={(event) => { setQuery(event.target.value); setLimit(PAGE); }} /></label>
        {tab !== "documents" && <><select aria-label="Document" value={doc} onChange={(event) => setDoc(event.target.value)}><option value="">Tous les documents</option>{data.documents.filter((item) => item.kind === "CCTP").map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select><select aria-label="Famille d’ouvrage" value={family} onChange={(event) => setFamily(event.target.value)}><option value="">Toutes les familles</option>{[...new Map(works.map((work) => [work.family, work.familyLabel]))].map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></>}</div>
      {tab === "documents" && <ul className="lib-list" data-history-documents>{documents.slice(0, limit).map((item) => <li key={item.id} data-history-document={item.kind}><div><b>{item.name}</b><p>{item.kind === "PRICES" ? `Prix, ${plural(item.prices, "référence")}` : item.status === "ready" ? `CCTP, ${item.works ? plural(item.works, "ouvrage reconnu", "ouvrages reconnus") : "aucun ouvrage de plâtrerie reconnu"}` : item.error || "CCTP"}, importé le {day(item.importedAt)}</p></div><span className={`lib-status ${item.status === "ready" ? "is-ok" : item.status === "failed" ? "is-bad" : ""}`}>{STATUS[item.status] || item.status}</span>
        <span className="lib-pair">{item.kind === "PRICES" ? <button type="button" onClick={onOpenPrices}>Voir les prix</button> : <>{item.toCheck > 0 ? <button type="button" data-history-open-check onClick={() => open("check", item.id)}>Vérifier ({item.toCheck})</button> : item.saved > 0 && <button type="button" onClick={() => open("saved", item.id)}>Voir</button>}{item.mine && <button type="button" className="lib-icon" aria-label={`Supprimer ${item.name}`} title="Supprimer" disabled={busy} onClick={() => remove(item)}><Trash2 size={16} /></button>}</>}</span></li>)}{!documents.length && <li className="lib-empty">Aucun document ne correspond.</li>}</ul>}
      {tab === "check" && <>{data.canManage && easy.length > 1 && <div className="lib-bulk"><label><input type="checkbox" data-history-pick-all checked={chosen.length === easy.length} onChange={(event) => setPicked(event.target.checked ? easy.map((work) => work.key) : [])} /> Tout sélectionner</label><button type="button" className="lib-main" data-history-save-picked disabled={busy || !chosen.length} onClick={() => save(chosen.map((work) => modelEntry(work)))}>{chosen.length ? `Enregistrer ${plural(chosen.length, "ouvrage")}` : "Enregistrer la sélection"}</button><small>Les informations à vérifier ne sont pas enregistrées avec la sélection.</small></div>}
        {!data.canManage && <p className="lib-hint">Seul un gestionnaire de la bibliothèque peut enregistrer ces ouvrages.</p>}
        <ul className="lib-cards">{toCheck.slice(0, limit).map((work) => <WorkToCheck key={work.key} work={work} questions={questions} canManage={data.canManage} busy={busy} picked={picked.includes(work.key)} onPick={() => setPicked(picked.includes(work.key) ? picked.filter((key) => key !== work.key) : [...picked, work.key])} onSave={save} onIgnore={() => ignore(work, true)} />)}</ul>
        {!toCheck.length && <p className="lib-empty" data-history-none>{waiting.length ? "Aucun ouvrage ne correspond à ces filtres." : "Tout est vérifié."}</p>}
        {ignored.length > 0 && <details className="lib-later" open={showIgnored} onToggle={(event) => setShowIgnored(event.currentTarget.open)}><summary>{plural(ignored.length, "ouvrage ignoré", "ouvrages ignorés")}</summary><ul className="lib-list">{ignored.map((work) => <li key={work.key}><div><b>{work.name}</b></div>{data.canManage && <button type="button" data-history-restore disabled={busy} onClick={() => ignore(work, false)}>Remettre à vérifier</button>}</li>)}</ul></details>}</>}
      {tab === "saved" && <ul className="lib-list" data-history-saved>{saved.slice(0, limit).map((work) => <li key={work.key}><div><b>{work.model.name}</b><p>CCTP, Mes ouvrages. Source : {sourceText({ title: work.versions[0].source.title, article: work.versions[0].article, page: work.versions[0].page })}</p></div><button type="button" onClick={() => onOpenModel(work.model.id)}>Voir l’ouvrage</button></li>)}{!doc && !family && prices.map((item) => <li key={item.id}><div><b>{item.name}</b><p>DPGF, Prix. {plural(item.prices, "référence")}</p></div><button type="button" onClick={onOpenPrices}>Voir les prix</button></li>)}{!saved.length && !prices.length && <li className="lib-empty">Aucun élément enregistré depuis vos documents.</li>}</ul>}
      {(tab === "documents" ? documents : tab === "check" ? toCheck : saved).length > limit && <button type="button" onClick={() => setLimit(limit + PAGE)}>Afficher la suite</button>}
    </>}
  </section>;
}

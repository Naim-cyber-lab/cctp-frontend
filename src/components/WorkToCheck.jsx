import { useState } from "react";
import { Eye, FileSearch } from "lucide-react";
import { checkWorkText, previewDraftWork } from "../api/client";
import { AnswerField, EDITABLE, answerText } from "./AnswerField";
import { modelEntry } from "./PastWorks";
import { sourceText } from "./WorkSheet";
import { WorkCoverage, WorkTabs, WorkWriting, blockLines, joinPrescription, useWorkPreview } from "./WorkFidelity";
import { WorkSourceViewer } from "./WorkSourceViewer";
import "../library.css";

const plural = (n, word, many = `${word}s`) => `${n} ${n > 1 ? many : word}`;
const LONG = new Set(["Q-CPL01", "Q-W06"]);

/** Une proposition lue dans un ancien CCTP : réponses, doutes à trancher, comparaison avec un modèle proche. Rien n'est enregistré sans clic. */
export function WorkToCheck({ work, questions, canManage, busy, picked, onPick, onSave, onIgnore }) {
  const version = work.versions[0], near = work.near;
  const [values, setValues] = useState(null), [accepted, setAccepted] = useState([]), [refused, setRefused] = useState([]), [added, setAdded] = useState([]), [tab, setTab] = useState(""), [viewer, setViewer] = useState(false), [texts, setTexts] = useState({});
  const entry = () => {
    const base = modelEntry(work, version);
    const answers = base.answers.map((row) => (values && JSON.stringify(values[row.questionId]) !== JSON.stringify(row.value) ? { questionId: row.questionId, value: values[row.questionId] } : row)).filter((row) => answerText(row.value).trim());
    for (const row of version.toConfirm.filter((one) => accepted.includes(one.questionId))) {
      if (!answers.some((one) => one.questionId === row.questionId)) answers.push({ questionId: row.questionId, value: row.value, ...(row.proof ? { metadata: { proof: row.proof } } : {}) });
      for (const [questionId, value] of Object.entries(row.gates || {})) if (questions.has(questionId) && !answers.some((one) => one.questionId === questionId)) answers.push({ questionId, value });
    }
    if (added.length) {   // phrases de l'ancien texte que l'utilisateur a choisi de garder
      const at = answers.findIndex((row) => row.questionId === "Q-CPL01"), value = added.reduce(joinPrescription, at < 0 ? "" : answerText(answers[at].value));
      if (at < 0) answers.push({ questionId: "Q-CPL01", value }); else answers[at] = { ...answers[at], value };
    }
    return { ...base, answers, ...(Object.keys(texts).length ? { texts } : {}) };
  };
  const now = entry(), draft = (own) => previewDraftWork({ name: now.name, workFamily: now.workFamily, answers: now.answers.map(({ questionId, value }) => ({ questionId, value })), text: version.text.slice(0, 30000), texts: own });
  const targets = (block) => (canManage ? [{ id: "work", label: "Cet ouvrage seulement", note: "Le texte est gardé quand vous validez l’ouvrage. Vos autres ouvrages ne changent pas.", saved: texts[block], done: "Texte prêt. Il sera gardé quand vous validerez l’ouvrage.",
    save: async (mode, text) => { const own = await checkWorkText(block, { mode, text }); setTexts((all) => ({ ...all, [block]: own })); }, reset: async () => drop(block), test: async (mode, text) => blockLines(await draft({ ...texts, [block]: { mode, text } }), block) }] : null);
  const drop = (block) => setTexts(({ [block]: _, ...rest }) => rest);
  const preview = useWorkPreview(() => draft(texts), JSON.stringify([now.answers, texts]), tab === "writing" || tab === "prescriptions");
  const source = { ...version.source, page: version.page, article: version.article }, openable = source.type === "reference";
  const facts = [...version.answers, ...version.toConfirm].filter((row) => row.proof?.excerpt).map((row) => ({ id: row.questionId, label: row.label, text: row.text, proof: row.proof }));
  const short = version.answers.filter((row) => !LONG.has(row.questionId)), long = version.answers.filter((row) => LONG.has(row.questionId)), doubts = version.toConfirm.filter((row) => !refused.includes(row.questionId));
  const left = doubts.filter((row) => !accepted.includes(row.questionId)).length;
  return <li className="lib-card" data-history-work={work.key}>
    <header>{canManage && !near && <input type="checkbox" aria-label={`Sélectionner ${work.name}`} data-history-pick checked={picked} onChange={onPick} />}
      <div><b>{work.name}</b><p>{work.familyLabel}, {plural(version.answers.length, "réponse récupérée", "réponses récupérées")}{left > 0 && `, ${plural(left, "information")} à vérifier`}</p><small data-history-source>{sourceText({ title: version.source.title, article: version.article, page: version.page })}{work.versions.length > 1 && `, et ${plural(work.versions.length - 1, "autre passage", "autres passages")}`}</small></div>
      <span className="lib-pair"><span className="lib-status is-warn">À vérifier</span><button type="button" data-history-eye onClick={() => setTab(tab === "writing" ? "" : "writing")} aria-expanded={tab === "writing"}><Eye size={15} /> Aperçu</button>{openable && <button type="button" data-history-view-source onClick={() => setViewer(true)}><FileSearch size={15} /> Voir la source</button>}</span></header>
    {near && <div className="lib-near" data-history-near><p><b>Vous avez déjà « {near.name} ».</b> {near.relation === "UNCERTAIN" ? "Calepin ne peut pas dire si c’est le même ouvrage." : "Cet ouvrage lui ressemble, avec des différences."}</p>
      {near.differences.length + near.missing.length > 0 && <div className="lib-scroll"><table><thead><tr><th scope="col">Caractéristique</th><th scope="col">Votre modèle</th><th scope="col">Nouveau document</th></tr></thead><tbody>{near.differences.map((row) => <tr key={row.topic}><th scope="row">{row.topic}</th><td>{row.a}</td><td><b>{row.b}</b></td></tr>)}{near.missing.map((topic) => <tr key={topic}><th scope="row">{topic}</th><td colSpan={2}>Précisé d’un seul côté</td></tr>)}</tbody></table></div>}</div>}
    <WorkTabs label={`Détail de ${work.name}`} tab={tab} onTab={(next) => setTab(next === tab ? "" : next)} tabs={[["answers", `Caractéristiques (${short.length})`], ["prescriptions", "Prescriptions"], ["writing", "Aperçu CCTP"], ["source", "Source"]]} />
    <div hidden={tab !== "answers"} className="lib-panel"><dl className="lib-table">{short.map((row) => { const question = questions.get(row.questionId); return <div key={row.questionId}><dt>{row.label}</dt><dd>{values && question && EDITABLE.has(question.answer_type) ? <AnswerField question={question} value={values[row.questionId]} onChange={(value) => setValues({ ...values, [row.questionId]: value })} /> : <span>{row.text}{row.proof?.page && <small>, page {row.proof.page}</small>}</span>}</dd></div>; })}</dl>
      {canManage && (values ? <button type="button" onClick={() => setValues(null)}>Annuler mes corrections</button> : <button type="button" data-history-correct onClick={() => setValues(Object.fromEntries(version.answers.map((row) => [row.questionId, row.value])))}>Corriger</button>)}</div>
    {doubts.length > 0 && <details open={left > 0} data-history-doubts><summary>À vérifier ({left})</summary><ul className="lib-questions">{doubts.map((row) => <li key={row.questionId}><span><b>{row.label} :</b> {row.text}{row.proof?.excerpt && <small>« {row.proof.excerpt} »{row.proof.page ? `, page ${row.proof.page}` : ""}</small>}</span>{canManage && (accepted.includes(row.questionId) ? <em>Confirmé</em> : <span className="lib-pair"><button type="button" onClick={() => setAccepted([...accepted, row.questionId])}>C’est exact</button><button type="button" onClick={() => setRefused([...refused, row.questionId])}>Écarter</button></span>)}</li>)}</ul><p className="lib-hint">Une information non confirmée n’est pas gardée.</p></details>}
    {tab === "prescriptions" && <div className="lib-panel">{long.map((row) => <div key={row.questionId}><h4>{row.label}</h4><p className="lib-text">{row.questionId === "Q-CPL01" ? answerText(now.answers.find((one) => one.questionId === "Q-CPL01")?.value) : row.text}</p></div>)}{!long.some((row) => row.questionId === "Q-CPL01") && added.length > 0 && <div><h4>Prescriptions ajoutées</h4><p className="lib-text">{added.join("\n")}</p></div>}<WorkCoverage state={preview} busy={busy} onAdd={canManage ? (line) => setAdded([...added, line]) : null} />{added.length > 0 && <p className="lib-hint" data-history-added>{plural(added.length, "phrase ajoutée", "phrases ajoutées")}. Elles seront gardées quand vous validerez l’ouvrage. <button type="button" onClick={() => setAdded([])}>Annuler ces ajouts</button></p>}</div>}
    {tab === "writing" && <WorkWriting state={preview} questions={questions} original={version.text} onSource={openable ? () => setViewer(true) : null} texts={texts} targets={targets} onReset={drop} />}
    {tab === "source" && <div className="lib-panel"><p>{sourceText({ title: source.title, article: source.article, page: source.page })}</p>{version.text && <p className="lib-text is-old">{version.text}</p>}</div>}
    {viewer && <WorkSourceViewer source={source} name={work.name} text={version.text} facts={facts} onClose={() => setViewer(false)} />}
    {canManage && <footer>{near ? <><button type="button" className="lib-main" data-history-variant disabled={busy} onClick={() => onSave([{ ...entry(), decision: "other" }])}>Créer une variante</button><button type="button" data-history-complete disabled={busy} onClick={() => onSave([{ ...entry(), decision: "same", templateId: near.id }])}>Compléter mon modèle</button></> : <button type="button" className="lib-main" data-history-save disabled={busy} onClick={() => onSave([entry()])}>Valider l’ouvrage</button>}<button type="button" data-history-ignore disabled={busy} onClick={onIgnore}>Ignorer</button></footer>}
    {near && canManage && <p className="lib-hint">Compléter ajoute seulement les réponses absentes. Vos réponses déjà validées ne changent pas.</p>}
  </li>;
}

import { useEffect, useMemo, useState } from "react";
import { getPastWorks, getWorkTemplate, updateWorkTemplate } from "../api/client";
import { QuestionField, enumerateQuestions } from "./PlatrerieQuestionnaire";
import { answerText } from "./AnswerField";
import { openLibraryAt } from "../utils/openLibrary";
import { LibDrawer } from "./LibDrawer";
import { VersionFacts, VersionSources, WorkPeek } from "./WorkPeek";
import { titleKey } from "../utils/chapterSuggestions";
import { isQuestionVisible } from "../utils/questionnaireLogic";

const filled = (value) => (Array.isArray(value) ? value.length > 0 : String(value ?? "").trim() !== "");
const same = (a, b) => answerText(a ?? "") === answerText(b ?? "");
// Dépendent du chantier : jamais enregistrées dans un modèle d'agence (même liste que le serveur).
const LOCAL = new Set(["Q-W01", "Q-W02", "Q-W03", "Q-G01", "Q-TRP02", "Q-PLF05", "Q-COM01", "Q-FEU04", "Q-HYG01", "Q-HYG03"]);
const isLocal = (question) => LOCAL.has(question.id) || question.scope === "Projet" || question.answer_type === "location";

function Fields({ rows, draft, origin, work, onChange }) {
  return <div className="ws-fields">{rows.map((row) => { const now = row.id in draft ? draft[row.id] : row.value, was = origin?.values?.[row.id];
    return <div key={row.id} data-work-field={row.id}><QuestionField question={row.question} family={work.family} workId={work.id} value={now} candidate={null} onChange={(value) => onChange(row.id, value)} />
      {filled(was) && !same(was, now) && <small>Ancien ouvrage : {answerText(was)}</small>}</div>; })}</div>;
}

/** CCTP-HIST-01 : modifier un ouvrage du projet sans quitter la page. Mêmes questions que le questionnaire, qui reste la seule source : la DPGF, le planning et le contrôle qualité suivent. */
export function WorkSheet({ projectId, lotName, manifest, state, workId, start = "facts", isAgency, onClose, onSaveAnswers, onTexts, onGo, onSaveModel, written, onRewrite }) {
  const work = state.works.find((one) => one.id === workId), name = String(work.answers?.["Q-W01"] || work.label || ""), origin = state.templateOrigin?.[workId] || null, texts = state.workTexts?.[workId] || {};
  const [draft, setDraft] = useState({}), [scope, setScope] = useState("project"), [busy, setBusy] = useState(false), [error, setError] = useState(""), [done, setDone] = useState(""), [library, setLibrary] = useState(null);
  const key = origin?.key || (origin?.templateId ? `tpl:${origin.templateId}` : "");
  const load = () => (key ? getPastWorks(projectId).then(setLibrary, () => setLibrary({ works: [] })) : Promise.resolve());
  useEffect(() => { load(); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const entry = library?.works.find((one) => one.key === key), version = entry?.versions.find((one) => one.source.title === origin?.past) || entry?.versions[0];
  const questions = useMemo(() => new Map(manifest.questions.map((question) => [question.id, question])), [manifest]);
  const answers = useMemo(() => ({ ...work.answers, ...draft }), [work.answers, draft]);
  // une réponse peut ouvrir d'autres questions : la liste suit la saisie en cours
  const rows = useMemo(() => enumerateQuestions(manifest, { ...state, works: [{ ...work, answers }] }).filter((row) => row.scope === work.id), [manifest, state, work, answers]);
  const changed = Object.keys(draft).filter((id) => !same(draft[id], work.answers?.[id])), dirty = changed.length > 0;
  const change = (id, value) => { setDone(""); setDraft((now) => ({ ...now, [id]: value })); };
  const title = rows.filter((row) => row.id === "Q-W01"), local = rows.filter((row) => row.id !== "Q-W01" && isLocal(row.question)), known = rows.filter((row) => !isLocal(row.question) && (filled(row.value) || row.id in draft)), empty = rows.filter((row) => !isLocal(row.question) && !filled(row.value) && !(row.id in draft));
  const canModel = isAgency && (!origin?.templateId || library?.canSaveTemplates), clean = Object.fromEntries(Object.entries(work.answers || {}).filter(([, value]) => filled(value)));
  const save = async () => {
    setBusy(true); setError("");
    try {
      const patch = Object.fromEntries(changed.map((id) => [id, draft[id]]));
      await onSaveAnswers(work.id, patch);
      setDraft({}); let text = "Enregistré dans ce projet. La DPGF et le planning suivent.";
      if (scope === "model" && origin?.templateId) {
        const shared = Object.entries(patch).filter(([id]) => !isLocal(questions.get(id) || { id }));
        if (shared.length) { const model = await getWorkTemplate(origin.templateId), now = new Map((model.answers || []).map((row) => [row.questionId, row])); shared.forEach(([id, value]) => (filled(value) ? now.set(id, { ...(now.get(id) || {}), questionId: id, value }) : now.delete(id))); await updateWorkTemplate(origin.templateId, { answers: [...now.values()], changeNote: `Modifié depuis un projet` }); await load(); text = "Enregistré dans ce projet et dans une nouvelle version de votre modèle d’agence."; } else text = "Enregistré dans ce projet. Ces informations dépendent du chantier : le modèle d’agence n’a pas changé.";
      } else if (scope === "model") await onSaveModel(work.id);
      setDone(text);
    } catch (reason) { setError(reason.message || "L’enregistrement a échoué."); } finally { setBusy(false); }
  };
  const close = () => { if (!document.querySelector("[data-writing-block-drawer], [data-work-source], [data-save-template-modal]")) onClose(); };   // Échap ferme d'abord la fenêtre du dessus
  const go = (id) => { onClose(); onGo(work.id, id); };
  return <LibDrawer title="Modifier l’ouvrage" dirty={dirty} onClose={close} data-work-peek-drawer={work.id}>
    <div className="ws-title"><h3>{name}</h3><p>{origin && <span className="lib-status" data-work-historical>Ouvrage historique</span>}<span className="lib-status">{lotName}</span>{origin?.values && !origin.validated && <span className="lib-status is-warn" data-work-to-check>À vérifier</span>}</p></div>
    <WorkPeek cctpId={projectId} name={name} family={work.family} answers={clean} project={state.project} texts={texts} onTexts={(patch) => onTexts(work.id, patch)} start={start === "source" ? "source" : ["writing", "rules"].includes(start) ? start : "answers"} canAgency={isAgency} questions={questions} original={version?.original || version?.text || ""}
      rules={{ projectId, work: { ...work, label: name, answers: clean }, project: state.project, texts, isAsked: (id) => isQuestionVisible(id, manifest.applicability, { ...state.project, ...answers, __family: work.family }), onGo: go }}
      model={entry?.template && library.canSaveTemplates && version?.templateId ? { id: version.templateId, name: entry.name, texts: version.texts } : null} onModelSaved={load}
      factsPanel={<div className="ws-facts" data-work-facts>{origin && <p className="lib-hint">Les performances reprises d’un ancien dossier doivent être vérifiées pour le projet actuel.</p>}
        <Fields rows={title} draft={draft} work={work} onChange={change} />
        {local.length > 0 && <section><h4>À adapter à ce projet</h4><Fields rows={local} draft={draft} origin={origin} work={work} onChange={change} /></section>}
        {known.length > 0 && <section><h4>{origin ? "Repris ou déjà renseigné" : "Caractéristiques"}</h4><Fields rows={known} draft={draft} origin={origin} work={work} onChange={change} /></section>}
        {empty.length > 0 && <details className="lib-fold" data-work-empty><summary>{empty.length} {empty.length > 1 ? "questions sans réponse" : "question sans réponse"}</summary><div><Fields rows={empty} draft={draft} origin={origin} work={work} onChange={change} /></div></details>}</div>}
      sourcePanel={!key ? <p className="lib-empty" data-work-no-source>Cet ouvrage a été créé dans ce projet, sans document d’origine.</p> : !library ? <p>Chargement…</p> : version ? <div className="pw"><div className="pw-more"><p className="ws-from" data-work-from>Repris de <b>{origin.past || origin.templateName}</b>{origin.versionNumber ? `, version ${origin.versionNumber} du modèle` : ""}{version.article ? `, article ${version.article}` : ""}{version.page ? `, page ${version.page}` : ""}</p><VersionFacts version={version} use="origin" /><VersionSources work={entry} version={version} /></div></div> : <p className="lib-empty" data-work-lost-source>Le document d’origine (« {origin.past || origin.templateName} ») n’est plus dans votre bibliothèque. Ses réponses restent dans ce projet.</p>} />
    {error && <p className="lib-error" role="alert">{error}</p>}
    {done && <div className="lib-done" role="status" data-work-saved>{done}{written && onRewrite && <button type="button" data-work-rewrite onClick={() => { onClose(); onRewrite(name); }}>Mettre à jour le texte du CCTP</button>}</div>}
    <footer className="work-foot ws-foot">{dirty && canModel && <fieldset data-work-scope><legend>Où enregistrer ?</legend><label><input type="radio" name="work-scope" value="project" checked={scope === "project"} onChange={() => setScope("project")} /> Cet ouvrage dans ce projet uniquement</label><label><input type="radio" name="work-scope" value="model" checked={scope === "model"} onChange={() => setScope("model")} /> Ce projet et mon modèle d’ouvrage dans la bibliothèque d’agence</label></fieldset>}
      {dirty && <p className="lib-hint">Les autres projets et la source historique originale restent inchangés.</p>}
      {dirty ? <><button type="button" className="lib-main" data-work-save disabled={busy} onClick={save}>{busy ? "Enregistrement…" : "Enregistrer"}</button><button type="button" disabled={busy} onClick={() => setDraft({})}>Annuler</button></> : <>{isAgency && <button type="button" data-work-save-agency disabled={busy} onClick={() => onSaveModel(work.id)}>Enregistrer pour mon agence</button>}{origin?.templateId && <button type="button" data-work-peek-library onClick={() => { onClose(); openLibraryAt(projectId, { section: "types", focus: origin.templateId }); }}>Consulter dans ma bibliothèque</button>}</>}</footer>
  </LibDrawer>;
}

/** Ancien ouvrage inséré comme texte dans la page : d'où il vient, et comment en faire un ouvrage suivi par le questionnaire et la DPGF. `kept` : ce que le projet a gardé à l'insertion. */
export function InsertedWorkSheet({ projectId, article, kept, lotName, onClose, onShow, onFollow }) {
  const [library, setLibrary] = useState(kept ? { works: [] } : null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  useEffect(() => { let live = true; getPastWorks(projectId).then((data) => live && setLibrary(data), () => live && setLibrary({ works: [] })); return () => { live = false; }; }, [projectId]);
  // une insertion ancienne ne dit que le nom du document : on retrouve l'ouvrage par son titre et ce document
  const from = kept?.source?.title || article.reused?.match(/« (.+) »/)?.[1] || "", key = kept?.key, found = library?.works.flatMap((work) => work.versions.map((version) => ({ work, version }))).find(({ work, version }) => version.source.title === from && (key ? work.key === key : titleKey(version.title) === titleKey(article.title)));
  const version = found?.version || (kept ? { title: kept.title, source: kept.source, article: kept.article, page: kept.page, answers: kept.answers || [], toConfirm: kept.toConfirm || [], text: kept.text || "", sections: [] } : null);
  const work = found?.work || { key, family: kept?.family };
  const follow = async () => { setBusy(true); setError(""); try { await onFollow(article, work, version); } catch (reason) { setError(reason.message || "L’ouvrage n’a pas pu être ajouté."); setBusy(false); } };
  return <LibDrawer title="Modifier l’ouvrage" onClose={() => !document.querySelector("[data-work-source]") && onClose()} data-inserted-work>
    <div className="ws-title"><h3>{article.title}</h3><p><span className="lib-status" data-work-historical>Ouvrage historique</span><span className="lib-status">{lotName}</span><span className="lib-status is-warn">À vérifier</span></p></div>
    {!library && !version ? <p>Chargement…</p> : !version ? <p className="lib-empty" data-work-lost-source>L’origine précise de ce texte n’est pas retrouvée{from ? ` : « ${from} » n’est plus dans votre bibliothèque` : ""}. Vous pouvez toujours le modifier directement dans la page.</p> : <>
      <p className="ws-from" data-work-from>Texte repris de <b>{from}</b>{version.article ? `, article ${version.article}` : ""}{version.page ? `, page ${version.page}` : ""}</p>
      {work.family && <section className="ws-follow"><h4>Le suivre dans le questionnaire</h4><p>Ses {version.answers.length} caractéristiques deviennent modifiables ici. L’ouvrage est ajouté à la DPGF et au planning. À la prochaine rédaction, Calepin écrit son article à la place de ce texte.</p><button type="button" className="lib-main" data-work-follow disabled={busy} onClick={follow}>{busy ? "Ajout…" : "Ajouter aux ouvrages du lot"}</button></section>}
      <div className="pw"><div className="pw-more"><VersionFacts version={version} use="origin" /><VersionSources work={work} version={version} /></div></div></>}
    {error && <p className="lib-error" role="alert">{error}</p>}
    <footer className="work-foot"><button type="button" data-work-show onClick={() => { onClose(); onShow(article); }}>Modifier le texte dans la page</button></footer>
  </LibDrawer>;
}

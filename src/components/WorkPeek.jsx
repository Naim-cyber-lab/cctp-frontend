import { useEffect, useMemo, useState } from "react";
import { BookOpenCheck, FileSearch, Layers3 } from "lucide-react";
import { checkWorkText, getPastWorks, previewPastWork, saveWritingBlockOverride, setProjectWritingBlock, setWorkTemplateText } from "../api/client";
import { joinLines } from "../utils/insertPastWork";
import { answerText } from "./AnswerField";
import { openLibraryAt } from "./InlinePersonalization";
import { LibDrawer } from "./LibDrawer";
import { WorkTabs, WorkWriting, blockLines, useWorkPreview } from "./WorkFidelity";
import { WorkRules } from "./WorkRules";
import { WorkSourceViewer } from "./WorkSourceViewer";
import "../past-works.css";
import "../library.css";

const proofText = (proof) => [proof?.excerpt && `« ${proof.excerpt.length > 150 ? `${proof.excerpt.slice(0, 150)}…` : proof.excerpt} »`, proof?.page && `page ${proof.page}`].filter(Boolean).join(", ");

const FAMILIES = { cloison: ["Toutes les cloisons", "les cloisons"], doublage: ["Tous les doublages", "les doublages"], plafond: ["Tous les plafonds", "les plafonds"] };

const filled = (value) => (Array.isArray(value) ? value.length > 0 : String(value ?? "").trim() !== "");

/** Réponses lues ou validées, avec la phrase d'où vient chacune. */
export function VersionFacts({ version, use = "answers" }) {
  return <>
      {version.answers.length > 0 && <dl>{version.answers.map((row) => <div key={row.questionId}><dt>{row.label}</dt><dd>{row.text}{proofText(row.proof) && <small data-past-work-proof>{proofText(row.proof)}</small>}</dd></div>)}</dl>}
      {version.absent?.length > 0 && <p className="pw-absent" data-past-work-absent><b>Non précisé dans ce document :</b> {version.absent.join(", ").toLowerCase()}</p>}
      {version.toConfirm.length > 0 && <p className="pw-doubt"><b>{use === "answers" ? "À confirmer après la reprise :" : "Lecture incertaine :"}</b> {version.toConfirm.map((row) => `${row.label} : ${row.text}`).join(" ; ")}</p>}
  </>;
}

/** Documents d'origine et ancien texte. */
export function VersionSources({ work, version, use = "answers" }) {
  const [viewer, setViewer] = useState(null), origins = version.origins?.length ? version.origins : [{ ...version.source, article: version.article, page: version.page }], text = version.original || version.text || "";
  return <>
    {origins.some((one) => one.type === "reference" && one.id) && <div className="lib"><button type="button" data-past-work-view-source onClick={() => setViewer(origins.find((one) => one.type === "reference" && one.id))}><FileSearch size={15} /> Ouvrir le document d’origine</button></div>}
      {version.origins?.length > 0 && <div className="pw-variants" data-past-work-origins><h6>Documents d’origine</h6><ul>{version.origins.map((one, i) => <li key={i}><b>{one.title}</b>{(one.article || one.page) && <small>{[one.article && `article ${one.article}`, one.page && `page ${one.page}`].filter(Boolean).join(", ")}</small>}</li>)}</ul></div>}
      {version.original && <details className="pw-original"><summary>Texte d’origine</summary><div className="pw-text">{joinLines(version.original).map((line, i) => <p key={i}>{line}</p>)}</div></details>}
      {version.sections?.length > 0 ? <div className="pw-sections" data-past-work-sections>{version.sections.map((section) => <div key={section.title}><h6>{section.title}{section.title === "Localisation" && <em>Ancien projet, non reprise</em>}</h6>{section.lines.map((line, i) => <p key={i}>{line.text}{line.conditional && <em>Sous condition</em>}{line.toAdapt && <em>À adapter</em>}</p>)}</div>)}</div> : version.text && !(work.template && use === "answers") && <div className="pw-text">{joinLines(version.text).map((line, i) => <p key={i}>{line}</p>)}</div>}
      {version.general?.length > 0 && <details className="pw-original" data-past-work-general><summary>Prescriptions générales du document qui visent cet ouvrage ({version.general.length})</summary><p className="pw-absent">Elles ne sont pas reprises avec l’ouvrage : votre lot a ses propres généralités.</p><div className="pw-text">{version.general.map((row, i) => <p key={i}>{row.text}{row.page ? ` (page ${row.page})` : ""}</p>)}</div></details>}
    {viewer && <WorkSourceViewer source={viewer} name={version.title} text={text} facts={version.answers.filter((row) => row.proof?.excerpt).map((row) => ({ id: row.questionId, label: row.label, text: row.text, proof: row.proof }))} onClose={() => setViewer(null)} />}
  </>;
}

/** LIB-UX-14 : l'ouvrage tel qu'il sera écrit dans ce projet, avant ou après sa reprise.
 *  `texts` : textes propres à cet ouvrage dans ce projet ; `model` : modèle d'agence à mettre à jour ({ id, name, texts }). */
export function WorkPeek({ cctpId, name, family, answers, project, texts, onTexts, model, onModelSaved, original, questions, pending = false, start = "answers", factsPanel, sourcePanel, rules = null, canAgency = false }) {
  const [tab, setTab] = useState(start), [open, setOpen] = useState("");
  const draft = (own, more = {}) => previewPastWork(cctpId, { ...more, name: name.slice(0, 300), family: family || "", answers, project: project || {}, texts: own, original: String(original || "").slice(0, 30000) });
  const preview = useWorkPreview(() => draft(texts), JSON.stringify([name, family, answers, project, texts]), tab === "writing");
  const keep = async (block, mode, text) => { const own = await checkWorkText(block, { mode, text }); onTexts((now) => ({ ...now, [block]: own })); return own; };
  const drop = (block) => onTexts(({ [block]: _, ...rest }) => rest);
  const test = async (block, mode, text) => blockLines(await draft({ ...texts, [block]: { mode, text } }), block);
  const targets = (block) => [
    { id: "work", label: "Cet ouvrage, dans ce projet uniquement", note: `${pending ? "Le texte sera utilisé quand vous reprendrez l’ouvrage." : "Le texte est utilisé à la prochaine rédaction du chapitre."} Votre bibliothèque ne change pas.`, saved: texts[block], done: pending ? "Texte prêt pour ce projet. Il sera utilisé quand vous reprendrez l’ouvrage." : "Enregistré pour cet ouvrage, dans ce projet.",
      save: (mode, text) => keep(block, mode, text), reset: async () => drop(block), test: (mode, text) => test(block, mode, text) },
    ...(model ? [{ id: "model", label: "Cet ouvrage, dans ma bibliothèque aussi", note: `Une nouvelle version de « ${model.name} » est créée${pending ? "" : ", et cet ouvrage change dans ce projet"}. Vos autres ouvrages et vos autres projets ne changent pas.`, initial: !pending, saved: model.texts?.[block], done: `Enregistré dans une nouvelle version de « ${model.name} ».`,
      save: async (mode, text) => { await setWorkTemplateText(model.id, block, { mode, text }); await keep(block, mode, text); await onModelSaved?.(); }, reset: async () => { await setWorkTemplateText(model.id, block, { mode: "INHERIT" }); drop(block); await onModelSaved?.(); }, test: (mode, text) => test(block, mode, text) }] : []),
    ...(canAgency && FAMILIES[family] ? [{ id: "family", label: "Cette famille d’ouvrages", note: `${FAMILIES[family][0]} de ce projet, puis de vos futurs projets après publication. Un ouvrage qui a son propre texte le garde.`, field: `Texte pour ${FAMILIES[family][1]}`, publishes: true,
      savedFrom: (found) => { const own = found.draft || found.override; return own?.scope?.worksOnly && own.scope.families?.includes(family) ? own : null; },
      warn: (found) => { const own = found.draft || found.override; return own && !(own.scope?.worksOnly && own.scope.families?.includes(family)) ? "Votre agence a déjà un texte pour ce passage, valable pour d’autres ouvrages. L’enregistrer ici le remplacerait." : ""; },
      done: "Appliqué à ce projet et enregistré en brouillon pour votre agence. Publiez-le pour vos futurs projets.",
      save: async (mode, text) => { const scope = { families: [family], worksOnly: true }; await saveWritingBlockOverride(block, text, mode, null, scope); await setProjectWritingBlock(cctpId, block, mode, text, { scope, agency: true }); if (texts[block]) drop(block); }, test: (mode, text) => test(block, mode, text) }] : [])];
  return <div className="work-peek" data-work-peek>
    <div className="lib"><WorkTabs label={`Détail de ${name}`} tab={tab} onTab={setTab} tabs={rules ? [["answers", "Réponses"], ["writing", "Texte CCTP"], ["rules", "Règles métier"], ["source", "Sources"]] : [["answers", "Caractéristiques"], ["writing", "Aperçu CCTP"], ["source", "Sources"]]} /></div>
    {tab === "rules" && <WorkRules {...rules} onBlock={(block) => { setOpen(block); setTab("writing"); }} />}
    {tab === "answers" && factsPanel}
    {tab === "writing" && <div className="lib"><WorkWriting state={preview} questions={questions} original={original} texts={texts} targets={targets} onReset={drop} projectId={cctpId} onStandard={() => draft({}, { standard: true })} open={open} onOpened={() => setOpen("")} /></div>}
    {tab === "source" && sourcePanel}
  </div>;
}

/** Le même détail, ouvert depuis le questionnaire d'un ouvrage déjà dans le projet. L'aperçu suit les réponses. */
export function WorkPeekDrawer({ projectId, work, name, project, origin, texts, onTexts, questions, onClose, isAsked = () => false, onGo, onSaveModel, isAgency = false }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const saveModel = async () => { setBusy(true); setError(""); try { await onSaveModel(); } catch (reason) { setError(reason.message || "L’enregistrement du projet a échoué."); } finally { setBusy(false); } };
  const go = (id) => { onClose(); onGo(id); };
  const [library, setLibrary] = useState(null), key = origin?.key || (origin?.templateId ? `tpl:${origin.templateId}` : "");
  const load = () => (key ? getPastWorks(projectId).then(setLibrary, () => setLibrary({ works: [] })) : Promise.resolve());
  useEffect(() => { load(); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const entry = library?.works.find((one) => one.key === key), version = entry?.versions.find((one) => one.source.title === origin?.past) || entry?.versions[0];
  const answers = useMemo(() => Object.fromEntries(Object.entries(work.answers || {}).filter(([, value]) => filled(value))), [work.answers]);
  const close = () => { if (!document.querySelector("[data-writing-block-drawer], [data-work-source], [data-save-template-modal]")) onClose(); };   // Échap ferme d'abord la fenêtre ouverte par-dessus
  const rows = Object.entries(answers).filter(([id]) => id !== "Q-W01");
  return <LibDrawer title={name} onClose={close} data-work-peek-drawer={work.id}>
    <p>{rows.length} {rows.length > 1 ? "réponses" : "réponse"} dans ce projet{origin && `, repris de « ${origin.templateName || origin.past} »${origin.versionNumber ? `, version ${origin.versionNumber}` : ""}`}</p>
    <WorkPeek cctpId={projectId} name={name} family={work.family} answers={answers} project={project} texts={texts} onTexts={onTexts} start="writing" canAgency={isAgency} rules={{ projectId, work: { ...work, label: name, answers }, project, texts, isAsked, onGo: onGo && go }} questions={questions} original={version?.original || version?.text || ""}
      model={entry?.template && library.canSaveTemplates && version?.templateId ? { id: version.templateId, name: entry.name, texts: version.texts } : null} onModelSaved={load}
      factsPanel={rows.length ? <dl className="lib-table">{rows.map(([id, value]) => <div key={id}><dt>{questions.get(id)?.label || id}</dt><dd><span>{answerText(value)}</span>{onGo && <button type="button" data-work-answer-go={id} aria-label={`Modifier : ${questions.get(id)?.label || id}`} onClick={() => go(id)}>Modifier</button>}</dd></div>)}</dl> : <p className="lib-empty">Aucune réponse pour l’instant.</p>}
      sourcePanel={!key ? <p className="lib-empty">Cet ouvrage a été créé dans ce projet, sans document d’origine.</p> : !library ? <p>Chargement…</p> : version ? <div className="pw"><div className="pw-more"><VersionSources work={entry} version={version} /></div></div> : <p className="lib-empty">Le document d’origine n’est plus dans votre bibliothèque.</p>} />
    {error && <p className="lib-error" role="alert">{error}</p>}
    {(onSaveModel || origin?.templateId) && <footer className="work-foot">{onSaveModel && <button type="button" className="lib-main" data-work-save-agency disabled={busy} onClick={saveModel}><Layers3 size={15} /> {busy ? "Préparation…" : "Enregistrer pour mon agence"}</button>}{origin?.templateId && <button type="button" data-work-peek-library onClick={() => { onClose(); openLibraryAt(projectId, { section: "types", focus: origin.templateId }); }}><BookOpenCheck size={15} /> Consulter dans ma bibliothèque</button>}</footer>}
  </LibDrawer>;
}

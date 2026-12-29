import { useEffect, useMemo, useState } from "react";
import { getPastWorks, previewPastWork } from "../api/client";
import { answerText } from "./AnswerField";
import { WorkCoverage, joinPrescription } from "./WorkFidelity";
import { WorkPeek } from "./WorkPeek";

const filled = (value) => (Array.isArray(value) ? value.length > 0 : String(value ?? "").trim() !== "");
const plain = (value) => String(value || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const fold = (value) => plain(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;
const VALUE = /(?:\b(\d+(?:[.,]\d+)?)\s*(mm|cm|m²|m\b|dB|kg\/m³|kg\/m²|lux)|\b(REI|EI|RE)\s*(\d{2,3}))/g;

/** Valeurs mesurées d'un texte : { mm: ["98"], EI: ["60"] }. */
export function measures(text) {
  const out = {};
  for (const [, value, unit, fire, minutes] of plain(text).matchAll(VALUE)) (out[unit || fire] ||= new Set()).add((value || minutes).replace(",", "."));
  return out;
}

/** Valeurs qu'un texte personnalisé écrit autrement que la réponse. `answers` : [[question, réponse affichée]]. Rien n'est signalé quand deux réponses portent sur la même unité : on ne saurait pas laquelle est visée. */
export function contradictions(standard, own, answers) {
  const before = measures(standard), after = measures(own), out = [];
  for (const unit of Object.keys(after)) {
    const fresh = [...after[unit]].filter((value) => !before[unit]?.has(value)), same = answers.map(([id, text]) => ({ id, text, values: measures(text)[unit] })).filter((row) => row.values);
    const lost = same.filter((row) => [...row.values].some((value) => before[unit]?.has(value) && !after[unit].has(value))), row = lost[0] || (same.length === 1 ? same[0] : null);
    if (!fresh.length || !row || fresh.some((value) => row.values.has(value))) continue;
    out.push({ id: row.id, unit, answer: row.text, written: /EI|RE/.test(unit) ? `${unit} ${fresh.join(", ")}` : `${fresh.join(", ").replace(/\./g, ",")} ${unit}` });
  }
  return out;
}

/** Ce que dit le CCTP déjà rédigé, s'il s'écarte de l'aperçu. */
function InDocument({ lines, preview, onShow }) {
  const known = useMemo(() => new Set((preview.data?.lines || []).map((line) => fold(line.text))), [preview.data]);
  if (!lines || !preview.data?.text) return null;
  const other = lines.filter((line) => fold(line) && !known.has(fold(line)));
  return <details className="lib-later wt-doc" data-work-in-document={other.length} open={other.length > 0 || undefined}><summary>{other.length ? `Le CCTP rédigé contient ${plural(other.length, "passage différent", "passages différents")}` : "Identique au CCTP déjà rédigé"}</summary>
    {other.length > 0 ? <><ul>{other.slice(0, 12).map((line, index) => <li key={index}>{line}</li>)}</ul>
      <p className="lib-hint">Ces passages ont été modifiés dans la rédaction, ou écrits avant vos dernières réponses. Vos modifications manuelles sont gardées à la prochaine rédaction du lot.</p></> : <p className="lib-hint">Les modifications faites dans la rédaction apparaîtront ici.</p>}
    <button type="button" data-work-in-document-show onClick={onShow}>Voir dans la rédaction</button></details>;
}

function More({ preview, projectId, name, work, project, texts, answers, questions, original, written, onAnswer, onGo, onShow, onRules }) {
  const [standard, setStandard] = useState(null), [kept, setKept] = useState([]), [draft, setDraft] = useState(""), own = Object.entries(texts).filter(([, text]) => text.mode !== "DISABLE"), signature = JSON.stringify([answers, project, texts]);
  useEffect(() => {
    if (!own.length) { setStandard(null); return undefined; }
    let live = true;
    previewPastWork(projectId, { name: name.slice(0, 300), family: work.family || "", answers, project: project || {}, texts: {}, original: "", standard: true }).then((data) => live && setStandard(data), () => {});
    return () => { live = false; };
  }, [signature]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = Object.entries({ ...project, ...answers }).filter(([id, value]) => filled(value) && questions.has(id)).map(([id, value]) => [id, answerText(value)]);
  const clashes = !standard ? [] : own.flatMap(([block, text]) => contradictions((standard.lines || []).filter((line) => line.blockId === block).map((line) => line.text).join(" "), text.text, rows).map((row) => ({ ...row, key: `${block}:${row.id}:${row.written}` }))).filter((row) => !kept.includes(row.key));
  const add = (line) => onAnswer("Q-CPL01", joinPrescription(answerText(answers["Q-CPL01"] ?? ""), line));
  return <div className="lib wt-more">
    {clashes.map((row) => <div key={row.key} className="wt-clash" role="alert" data-work-text-clash={row.id}><p><b>Le texte et la réponse ne disent pas la même chose.</b> Votre texte indique {row.written}. La réponse « {questions.get(row.id)?.label} » est : {row.answer}.</p>
      <div className="lib-actions"><button type="button" className="lib-main" data-work-text-clash-fix onClick={() => onGo(row.id)}>Corriger la réponse</button><button type="button" onClick={() => setKept([...kept, row.key])}>Garder les deux</button></div></div>)}
    <InDocument lines={written} preview={preview} onShow={onShow} />
    {original && <details className="lib-later" data-work-text-history><summary>Reprendre des phrases de l’ancien CCTP</summary><WorkCoverage state={preview} onAdd={add} /></details>}
    <form className="wt-add" onSubmit={(event) => { event.preventDefault(); if (draft.trim()) { add(draft.replace(/\s+/g, " ").trim()); setDraft(""); } }}><label>Ajouter une phrase à cet ouvrage<textarea rows={2} maxLength={1500} data-work-text-add value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Ex. Prévoir un renfort au droit des équipements lourds." /></label><button type="submit" data-work-text-add-save disabled={!draft.trim()}>Ajouter</button></form>
    <p className="lib-hint">Vos changements s’appliquent à ce projet tout de suite. <button type="button" className="link-button" data-work-text-rules onClick={onRules}>Voir les règles de rédaction</button></p>
  </div>;
}

/** CCTP-UX-10 : le texte de l'ouvrage, écrit par le vrai moteur, à lire et à modifier avant toute rédaction du lot. */
export function WorkText({ projectId, work, state, manifest, isAgency, written, onTexts, onAnswer, onGo, onRules, onShow }) {
  const name = String(work.answers?.["Q-W01"] || work.label || ""), origin = state.templateOrigin?.[work.id], key = origin?.key || (origin?.templateId ? `tpl:${origin.templateId}` : ""), texts = state.workTexts?.[work.id] || {}, [library, setLibrary] = useState(null);
  const load = () => (key ? getPastWorks(projectId).then(setLibrary, () => setLibrary({ works: [] })) : Promise.resolve());
  useEffect(() => { load(); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const questions = useMemo(() => new Map(manifest.questions.map((question) => [question.id, question])), [manifest]), answers = useMemo(() => Object.fromEntries(Object.entries(work.answers || {}).filter(([, value]) => filled(value))), [work.answers]);
  const entry = library?.works.find((one) => one.key === key), version = entry?.versions.find((one) => one.source.title === origin?.past) || entry?.versions[0], original = version?.original || version?.text || "";
  return <section className="wt" data-work-text={work.id}>
    <WorkPeek only="writing" start="writing" cctpId={projectId} name={name} family={work.family} answers={answers} project={state.project} texts={texts} onTexts={(change) => onTexts(work.id, change)} canAgency={isAgency} questions={questions} original={original}
      model={entry?.template && library.canSaveTemplates && version?.templateId ? { id: version.templateId, name: entry.name, texts: version.texts } : null} onModelSaved={load}
      after={(preview) => <More preview={preview} projectId={projectId} name={name} work={work} project={state.project} texts={texts} answers={answers} questions={questions} original={original} written={written?.(work.id)} onAnswer={(id, value) => onAnswer(work.id, id, value)} onGo={onGo} onShow={() => onShow(work.id)} onRules={onRules} />} />
  </section>;
}

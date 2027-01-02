import { Check, ChevronDown, Clock, Pencil, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { apiFetch } from "../api/client";
import { AnswerInput } from "./QuestionConsequencesPanel";
import { SourceRef } from "./SourceRef";
import "./work-review.css";

// 1051 à 1054 — briques communes des cartes d'ingestion : section repliable, décision réponse par réponse, choix d'un ouvrage du projet.
export const many = (n, one, more) => `${n} ${n > 1 ? more : one}`;
export const shortName = (label) => String(label || "").split("›").pop().trim();
const errorText = (e) => e?.detail?.message || (typeof e?.detail === "string" ? e.detail : "") || e?.message || "Une erreur est survenue";

/** Section fermée par défaut ; toute la ligne de titre est cliquable et la position de lecture ne bouge pas. */
export function Fold({ id, title, count, open, onToggle, children }) {
  const [own, setOwn] = useState(false);
  const shown = open ?? own, toggle = () => (onToggle ? onToggle(!shown) : setOwn(!shown));
  return <div className="wr-fold" data-fold={id}>
    <button type="button" className="wr-fold-head" aria-expanded={shown} onClick={toggle}><span>{title}</span>{count !== undefined && count !== null && <em data-fold-count>{count}</em>}<ChevronDown size={17} aria-hidden="true" /></button>
    {shown && <div className="wr-fold-body">{children}</div>}
  </div>;
}

/** État gardé hors de la carte (`store`) : changer de vue ou fermer une fiche ne perd aucun choix. */
export function useKept(store, key, initial) {
  const [value, setValue] = useState(() => (store?.has(key) ? store.get(key) : initial));
  const set = useCallback((next) => setValue((old) => { const v = typeof next === "function" ? next(old) : next; store?.set(key, v); return v; }), [store, key]);
  return [value, set];
}

const uncertain = (item) => ["INFERRED", "CHECK"].includes(item.reliability.code) || Boolean(item.association);   // bien lue, mais peut-être rangée dans la mauvaise question
const asText = (v) => (Array.isArray(v) ? v.join(" ; ") : String(v ?? ""));

/** Décisions de l'utilisateur sur chaque réponse lue. Sans décision : écrite noir sur blanc = retenue ; déduite ou peu sûre = laissée à confirmer. */
export function useReview(items, store, key) {
  const [decisions, setDecisions] = useKept(store, `${key}:decisions`, {});
  const set = (id, value) => setDecisions((d) => { const next = { ...d }; if (value) next[id] = value; else delete next[id]; return next; });
  const stateOf = (item) => decisions[item.factId]?.status || (uncertain(item) ? "OPEN" : "SURE");
  const answers = items.filter((i) => !i.identity && (i.questionId || decisions[i.factId]?.status === "CORRECT"));
  const waiting = answers.filter((i) => ["OPEN", "LATER"].includes(stateOf(i)));
  const kept = answers.filter((i) => ["SURE", "CONFIRM", "CORRECT", "REPLACE"].includes(stateOf(i)));
  const payload = Object.fromEntries(items.filter((i) => decisions[i.factId]).map((i) => [i.factId, decisions[i.factId]]));
  return { decisions, set, stateOf, answers, waiting, kept, undecided: answers.filter((i) => stateOf(i) === "OPEN"), payload };
}

/** Correction avec le vrai composant de la question : liste, Oui/Non, valeur et unité, texte, choix multiple — réponses personnalisées de l'agence comprises. */
export function CorrectForm({ item, questions, family, value, onSave, onCancel }) {
  const usable = useMemo(() => Object.entries(questions || {}).filter(([, q]) => !family || q.families.includes(family)).sort((a, b) => a[1].label.localeCompare(b[1].label, "fr")), [questions, family]);
  const [qid, setQid] = useState(value?.question_id || item.questionId || item.manual?.[0]?.questionId || "");
  const [answer, setAnswer] = useState(asText(value?.answer ?? (item.questionId ? item.answer : item.manual?.[0]?.answer)));
  const [change, setChange] = useState(false);
  const q = questions?.[qid], hint = item.manual?.find((m) => m.questionId === qid);
  const pick = (id) => { const m = item.manual?.find((x) => x.questionId === id); setQid(id); setAnswer(asText(m ? m.answer : id === item.questionId ? item.answer : questions[id]?.options.length ? "" : item.read)); };
  return <div className="wr-correct" data-answer-editor>
    {item.questionId && !change ? <p><b>{q?.label || item.label}</b> <button type="button" className="link-button" data-answer-other-question onClick={() => setChange(true)}>Choisir une autre question</button></p>
      : <label>Question qui reçoit cette information<select value={qid} data-answer-question onChange={(e) => pick(e.target.value)}><option value="">Choisir…</option>
        {item.manual?.length > 0 && <optgroup label="Proposées par Calepin">{item.manual.filter((m) => questions?.[m.questionId]).map((m) => <option key={m.questionId} value={m.questionId}>{questions[m.questionId].label}</option>)}</optgroup>}
        <optgroup label="Toutes les questions de ce type d’ouvrage">{usable.map(([id, x]) => <option key={id} value={id}>{x.label}</option>)}</optgroup></select></label>}
    {hint?.note && <small>{hint.note}</small>}
    {q && <div data-answer-input><AnswerInput type={q.type} options={q.options} value={answer} onChange={setAnswer} example={q.example} /></div>}
    <small>Valeur lue dans le document : {item.read}. Elle reste conservée.</small>
    <div className="di-actions"><button type="button" className="di-btn is-primary" data-answer-save disabled={!qid || !answer.trim()} onClick={() => onSave({ status: "CORRECT", question_id: qid, answer: answer.trim(), open_with: hint?.with || {} })}><Check size={15} />Retenir cette réponse</button>
      <button type="button" className="di-btn" onClick={onCancel}>Annuler</button></div></div>;
}

const STATE = { SURE: ["Écrite dans le document", "ok"], CONFIRM: ["Confirmée", "ok"], CORRECT: ["Corrigée par vous", "ok"], REPLACE: ["Remplacera la réponse actuelle", "ok"], OPEN: ["À confirmer", "wait"], LATER: ["Laissée à confirmer", "wait"], REJECT: ["Rejetée", "off"], KEEP: ["Réponse actuelle conservée", "off"] };

/** Une réponse lue : valeur, état, source, explication, puis Confirmer / Corriger / Rejeter / Plus tard. */
export function AnswerRow({ item, review, questions, family, names, onSource, row }) {
  const [editing, setEditing] = useState(false);
  const state = review.stateOf(item), decided = review.decisions[item.factId], [label, tone] = STATE[state];
  const conflict = row?.state === "CONFLICT", mapped = Boolean(item.questionId || decided?.status === "CORRECT");
  const qid = decided?.question_id || item.questionId, title = mapped ? questions?.[qid]?.label || item.label : item.conceptLabel;
  const set = (status) => review.set(item.factId, status ? { status } : null);
  return <li className="wr-answer" data-work-answer={mapped ? qid : ""} data-answer-fact={item.factId} data-answer-state={state}>
    <div className="wr-answer-head"><div><span className="di-label">{title}</span><b data-answer-value>{decided?.answer || (mapped ? item.answer : item.read)}</b></div>
      <em className={`wr-state is-${mapped ? tone : "off"}`}>{mapped ? label : state === "REJECT" ? "Rejetée" : "Sans question correspondante"}</em></div>
    {mapped && uncertain(item) && ["OPEN", "LATER"].includes(state) && <p className="di-warn" data-answer-reason>{item.association || item.explanation || item.reliability.reason || "Calepin n’est pas certain de cette lecture."}</p>}
    {!mapped && state !== "REJECT" && <p className="di-muted" data-answer-unmapped>Gardée comme référence avec sa source. Vous pouvez la reporter vous-même dans une question.</p>}
    {conflict && !["KEEP", "REPLACE"].includes(state) && <p className="di-warn" data-answer-conflict>Réponse déjà saisie : « {row.current} ». Elle n’est pas remplacée sans votre accord.</p>}
    {item.role && !item.explanation && state === "OPEN" && <p className="di-muted">{item.role}</p>}
    {item.source && <SourceRef compact={!uncertain(item)} source={item.source} names={names} article={item.article} onOpen={() => onSource(item.factId)} data-answer-source={item.factId} />}
    {editing ? <CorrectForm item={item} questions={questions} family={family} value={decided} onCancel={() => setEditing(false)} onSave={(d) => { review.set(item.factId, d); setEditing(false); }} />
      : <div className="wr-answer-actions">
        {conflict && state !== "REPLACE" && <button type="button" className="di-btn" data-answer-replace onClick={() => set("REPLACE")}>Remplacer par « {row.proposed} »</button>}
        {conflict && state !== "KEEP" && <button type="button" className="di-btn" data-answer-keep onClick={() => set("KEEP")}>Garder « {row.current} »</button>}
        {mapped && uncertain(item) && state !== "CONFIRM" && !conflict && <button type="button" className="di-btn" data-answer-confirm onClick={() => set("CONFIRM")}><Check size={14} />Confirmer</button>}
        <button type="button" className="link-button" data-answer-correct onClick={() => setEditing(true)}><Pencil size={13} />{mapped ? "Corriger" : "Reporter dans une question"}</button>
        {mapped && uncertain(item) && state !== "LATER" && <button type="button" className="link-button" data-answer-later onClick={() => set("LATER")}><Clock size={13} />À confirmer plus tard</button>}
        {state !== "REJECT" ? <button type="button" className="link-button" data-answer-reject onClick={() => set("REJECT")}><X size={13} />Rejeter</button> : null}
        {decided && <button type="button" className="link-button" data-answer-undo onClick={() => set(null)}>Annuler ma décision</button>}</div>}
  </li>;
}

const CHANGE = { NEW: "Nouvelle réponse", SAME: "Inchangée", REPLACED: "Remplacée", CONFLICT: "Conflit : à vous de choisir", LATER: "Restera à confirmer" };
/** Avant / après, question par question, une fois l'ouvrage choisi. */
export function Comparison({ rows, skip = [] }) {
  const shown = (rows || []).filter((r) => !skip.includes(r.questionId));
  if (!shown.length) return null;
  return <ul className="wr-compare" data-comparison>{shown.map((r, i) => <li key={r.questionId + i} data-compare={r.questionId} data-compare-state={r.state}>
    <span className="di-label">{r.label}</span><span>{r.current && r.state !== "SAME" && <><span className="di-old">{r.current}</span> → </>}<b>{r.proposed ?? "Réponse retirée"}</b></span><em className={`wr-state is-${{ CONFLICT: "wait", LATER: "wait", SAME: "off" }[r.state] || "ok"}`}>{CHANGE[r.state]}</em></li>)}</ul>;
}

/** Ouvrages du projet, reconnaissables et classés par compatibilité. Rien n'est présélectionné.
 *  1068 : un ouvrage où une incohérence est détectée reste sélectionnable, après confirmation explicite ; il est masqué par défaut et son incohérence est expliquée. */
export const incoherent = (w) => w?.compatibility?.code === "INCOMPATIBLE";
export function TargetPicker({ base, factIds, value, onChange, multiple = false, revision }) {
  const [state, setState] = useState(null), [other, setOther] = useState(false), [pending, setPending] = useState(null);
  useEffect(() => {
    let live = true;
    apiFetch(`${base}/work-proposals/targets`, { method: "POST", body: JSON.stringify({ fact_ids: factIds }) }).then((d) => live && setState(d)).catch((e) => live && setState({ error: errorText(e) }));
    return () => { live = false; };
  }, [base, factIds.join(), revision]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!state) return <p className="di-muted">Recherche des ouvrages du projet…</p>;
  if (state.error) return <p className="di-warn" role="alert">{state.error}</p>;
  if (!state.works.length) return <p className="di-muted" data-targets-empty>Aucun ouvrage dans ce projet pour le moment. Créez d’abord l’ouvrage concerné, ou gardez cette information pour plus tard.</p>;
  const possible = state.works.filter((w) => !incoherent(w)), blocked = state.works.filter(incoherent);
  const chosen = (w) => value.some((v) => v.workId === w.workId) || pending?.workId === w.workId;
  const add = (w) => onChange(multiple ? [...value.filter((v) => v.workId !== w.workId), w] : [w]);
  const pick = (w) => {
    if (value.some((v) => v.workId === w.workId)) { if (multiple) onChange(value.filter((v) => v.workId !== w.workId)); return; }
    if (incoherent(w)) { setPending(w); if (!multiple) onChange([]); return; }   // confirmation explicite avant de l'ajouter
    setPending(null); add(w);
  };
  const card = (w) => { const off = incoherent(w); return <label key={w.workId} className={`wr-target${off ? " is-off" : ""}`} data-target={w.workId} data-target-compat={w.compatibility.code}>
    <input type={multiple ? "checkbox" : "radio"} name={`t-${factIds[0]}`} checked={chosen(w)} onChange={() => pick(w)} />
    <span><b>{w.label}</b><small>{[w.lotLabel, w.familyLabel, w.location].filter(Boolean).join(" · ")}</small>{w.characteristics.length > 0 && <small>{w.characteristics.join(" · ")}</small>}
      <small data-target-progress>{w.progress.answered} question{w.progress.answered > 1 ? "s" : ""} renseignée{w.progress.answered > 1 ? "s" : ""} sur {w.progress.total}</small></span>
    <span className="wr-target-fit"><em className={`wr-state is-${{ COMPATIBLE: "ok", TO_CONFIRM: "wait", INCOMPATIBLE: "off" }[w.compatibility.code]}`}>{off ? "Incohérence détectée" : w.compatibility.code === "COMPATIBLE" ? "Recommandé" : w.compatibility.label}</em><small>{w.compatibility.reason}</small></span></label>; };
  return <div className="wr-targets" role="group" aria-label="Ouvrages du projet" data-targets>
    {possible.length ? possible.map(card) : <p className="di-muted" data-targets-none>Aucun ouvrage recommandé pour cette information. Vous pouvez créer l’ouvrage, choisir un autre ouvrage ci-dessous ou garder l’information pour plus tard.</p>}
    {blocked.length > 0 && <button type="button" className="link-button" data-targets-blocked aria-expanded={other} onClick={() => setOther(!other)}>{other ? "Masquer les autres ouvrages" : `Afficher ${many(blocked.length, "autre ouvrage", "autres ouvrages")} (incohérence détectée)`}</button>}
    {other && blocked.map(card)}
    {pending && <div className="di-warn" role="alert" data-target-incoherence={pending.workId}>
      <b>Incohérence détectée avec « {pending.label} »</b>
      <p>{pending.compatibility.reason}</p>
      <p>Si vous confirmez, l’information sera rattachée à cet ouvrage comme référence, avec sa source : le type de l’ouvrage et ses réponses ne changent pas. Vous pouvez aussi corriger l’information extraite ou choisir un autre ouvrage.</p>
      <span className="di-actions"><button type="button" className="di-btn is-primary" data-target-accept onClick={() => { add(pending); setPending(null); }}>Rattacher malgré l’incohérence</button><button type="button" className="di-btn is-quiet" onClick={() => setPending(null)}>Annuler</button></span></div>}</div>;
}

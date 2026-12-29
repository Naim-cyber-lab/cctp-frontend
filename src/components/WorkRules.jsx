import { useEffect, useRef, useState } from "react";
import { apiFetch } from "../api/client";

const STATES = { TRIGGERED: ["Déclenchée", "is-ok"], UNMET: ["Condition non remplie", ""], MISSING: ["Information manquante", "is-warn"] };

function Rule({ rule, onGo, onBlock }) {
  const [label, look] = STATES[rule.state], known = rule.answers.filter((row) => row.answer), open = rule.answers.filter((row) => !row.answer);
  return <div className="wr-rule" data-work-rule={rule.state}>
    <header><b>{rule.title}</b><span className={`lib-status ${look}`}>{label}</span></header>
    <p>{rule.effect.replace(/\.$/, "")}. {rule.condition ? `Condition : ${rule.condition}. ` : ""}Origine : {rule.origin}.</p>
    {known.length > 0 && <div className="wr-answers">{known.map((row) => <span key={row.questionId}>{row.label} <b>{row.answer}</b></span>)}</div>}
    {open.length > 0 && <p>Sans réponse : {open.slice(0, 2).map((row) => row.label).join(" ")}{open.length > 2 && ` Et ${open.length - 2} autre${open.length > 3 ? "s" : ""}.`}</p>}
    {rule.target?.block && rule.state === "TRIGGERED" ? <button type="button" data-work-rule-edit onClick={() => onBlock(rule.target.block)}>Modifier le texte</button>
      : rule.answers.length > 0 && onGo && <button type="button" data-work-rule-go onClick={() => onGo((rule.answers.find((row) => !row.answer) || rule.answers[0]).questionId)}>Voir la question</button>}
  </div>;
}

/** Règles qui concernent cet ouvrage : celles qui s'appliquent, puis les autres règles de sa famille. */
export function WorkRules({ projectId, work, project, texts, isAsked, onGo, onBlock }) {
  const [state, setState] = useState({ data: null, error: "" }), [turn, setTurn] = useState(0), seen = useRef(0), signature = JSON.stringify([work.id, work.family, work.answers, project, texts]);
  useEffect(() => {
    const mine = ++seen.current;
    apiFetch(`/cctps/${projectId}/work-rules`, { method: "POST", body: JSON.stringify({ work: { id: work.id, family: work.family, label: work.label, answers: work.answers }, project: project || {}, texts }) })
      .then((data) => mine === seen.current && setState({ data, error: "" }), (reason) => mine === seen.current && setState({ data: null, error: reason.message || "Les règles ne sont pas disponibles." }));
  }, [projectId, signature, turn]); // eslint-disable-line react-hooks/exhaustive-deps
  if (state.error) return <p className="lib-error" role="alert">{state.error} <button type="button" onClick={() => setTurn(turn + 1)}>Réessayer</button></p>;
  if (!state.data) return <p>Lecture des règles…</p>;
  const groups = state.data.groups.map((group) => ({ ...group, rules: group.rules.map((rule) => (rule.questionId && isAsked(rule.questionId) ? { ...rule, state: "TRIGGERED" } : rule)) }));
  return <div className="wr" data-work-rules>
    {state.data.missing.length > 0 && <details className="lib-later" data-work-rules-missing><summary>{state.data.missing.length} question{state.data.missing.length > 1 ? "s" : ""} sans réponse pour cet ouvrage</summary><ul>{state.data.missing.map((row) => <li key={row.questionId}>{row.label}</li>)}</ul></details>}
    {groups.map((group) => { const on = group.rules.filter((rule) => rule.state === "TRIGGERED"), off = group.rules.filter((rule) => rule.state !== "TRIGGERED"), row = (rule, index) => <Rule key={`${rule.title}:${index}`} rule={rule} onGo={onGo} onBlock={onBlock} />;
      return <section key={group.key} data-work-rules-group={group.key}><h3>{group.label}<small>{on.length} déclenchée{on.length > 1 ? "s" : ""}</small></h3>
        {on.length > 0 ? <div className="wr-list">{on.map(row)}</div> : <p className="lib-empty">Aucune règle ne s’applique à cet ouvrage avec ses réponses.</p>}
        {off.length > 0 && <details className="lib-fold" data-work-rules-other><summary>{off.length} autre{off.length > 1 ? "s" : ""} règle{off.length > 1 ? "s" : ""} de cette famille d’ouvrages</summary><div>{off.map(row)}</div></details>}</section>; })}
  </div>;
}

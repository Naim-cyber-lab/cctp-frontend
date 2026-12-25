import { useEffect, useState } from "react";
import { apiFetch } from "../api/client";

/** 1026 — « Impact métier » d'une question : ce que la réponse change dans le CCTP d'abord, puis DPGF, Planning et contrôles seulement si l'effet est réel.
 *  La réponse testée ne modifie rien : c'est un aperçu tiré du contrat d'impact (QUESTION_IMPACT_CONTRACTS_PLATRERIE_V2). */
const MODULES = [["dpgf", "DPGF"], ["planning", "Planning"], ["control", "Contrôles et interfaces"]];

export function QuestionImpactPanel({ questionId, initialAnswer = "", projectId }) {
  const [applied, setApplied] = useState(null);
  useEffect(() => { if (!projectId) return undefined; let alive = true; apiFetch(`/cctps/${projectId}/question-impacts`).then((r) => alive && setApplied({ blocks: (r.blocks || []).filter((b) => b.questionId === questionId), outputs: (r.outputs || []).filter((o) => o.questionId === questionId) })).catch(() => {}); return () => { alive = false; }; }, [projectId, questionId]);
  const [answer, setAnswer] = useState(initialAnswer || "");
  const [data, setData] = useState(null), [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    const query = answer ? `?answer=${encodeURIComponent(answer)}` : "";
    apiFetch(`/question-impact/${encodeURIComponent(questionId)}${query}`)
      .then((result) => { if (alive) { setData(result); setError(""); } })
      .catch(() => { if (alive) { setData(null); setError("Aucun contrat d’impact n’est encore défini pour cette question."); } });
    return () => { alive = false; };
  }, [questionId, answer]);
  if (error) return <p className="muted" data-question-impact-metier data-impact-missing>{error}</p>;
  if (!data) return <p className="muted">Chargement de l’impact…</p>;
  const choices = data.answers || [];
  return <div data-question-impact-metier style={{ display: "grid", gap: 10 }}>
    <section data-impact-cctp style={{ border: "1px solid #dfe6df", borderRadius: 10, padding: 10, background: "#f8faf7" }}>
      <b style={{ display: "block", marginBottom: 4 }}>Ce que cette réponse change dans le CCTP</b>
      <p style={{ margin: "0 0 6px" }} data-impact-cctp-effect>{data.cctp.effect}</p>
      {choices.length > 0 && <label style={{ display: "grid", gap: 4 }}><small className="muted">Tester une réponse (rien n’est enregistré)</small>
        <select data-impact-answer value={answer} onChange={(event) => setAnswer(event.target.value)}>
          <option value="">— Choisir une réponse —</option>
          {choices.map((item) => <option key={item.answer} value={item.answer}>{item.answer}</option>)}</select></label>}
      {answer && <p style={{ margin: "6px 0 0" }} data-impact-answer-effect data-answer-state={data.answerState}>
        {data.answerState === "DISABLED" || data.answerState === "NONE_SELECTED" ? <b>Exigence désactivée : </b> : data.answerState === "TO_CONFIRM" ? <b>À confirmer : </b> : <b>Avec « {answer} » : </b>}
        {data.cctp.answerEffect}
        {!data.cctp.final && <><br /><small className="muted" data-impact-not-final>Ce bloc ne sera pas considéré comme finalisé tant que la réponse n’est pas confirmée.</small></>}</p>}
      <small className="muted" data-impact-block>Bloc CCTP : {data.section}</small>
    </section>
    {applied && applied.blocks.length > 0 && <section data-question-applied style={{ border: "1px solid #cfe0d5", background: "#f4f9f5", borderRadius: 10, padding: 10, display: "grid", gap: 4 }}>
      <b>Sur ce projet, avec les réponses enregistrées</b>
      {applied.blocks.map((block) => <span key={block.id} data-question-applied-block data-status={block.status} style={{ fontSize: 13 }}>{block.targetLabel ? `${block.targetLabel} : ` : "Projet : "}« {String(block.answer)} » → {block.status === "APPLIED" ? "bloc CCTP appliqué" : block.status === "TO_CONFIRM" ? "à confirmer, bloc non finalisé" : "exigence désactivée"}{applied.outputs.filter((o) => o.targetId === block.targetId).map((o) => ` · ${({ DPGF_PROPOSAL: "proposition DPGF", PLANNING_PROPOSAL: "proposition Planning", CONTROL_POINT: o.status === "TO_TREAT" ? "point à traiter" : "point de contrôle" })[o.type]}`).join("")}</span>)}
      <small className="muted">Les propositions DPGF et Planning ne créent ni prix, ni quantité, ni durée.</small></section>}
    {MODULES.map(([key, name]) => <section key={key} data-impact-module={key} data-has-impact={String(data[key].hasImpact)} style={{ borderLeft: `3px solid ${data[key].hasImpact ? "#2f6b4f" : "#d6dbd4"}`, padding: "2px 0 2px 10px" }}>
      <b>{name}</b><p style={{ margin: "2px 0 0" }} className={data[key].hasImpact ? "" : "muted"}>{data[key].effect}</p></section>)}
  </div>;
}

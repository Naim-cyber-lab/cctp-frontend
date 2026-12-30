import { useEffect, useState } from "react";
import { apiFetch } from "../api/client";
import { Fold } from "./ReviewParts";

// SCAN-05/06 — ce que la lecture longue a trouvé : une conclusion pour chaque question, puis une fiche par page. Consultation seule : on valide sur la carte de l'ouvrage.
const STATES = { found: "Trouvées dans l’article", deduced: "Écrites ailleurs ou autrement, à vérifier", conflict: "Plusieurs valeurs dans le document" };
const many = (n, one, more) => `${n} ${n > 1 ? more : one}`;

function Questions({ part }) {
  const absent = part.questions.filter((q) => q.state === "absent"), closed = part.questions.filter((q) => q.state === "closed");
  return <div className="lr-find">
    {Object.entries(STATES).map(([state, title]) => {
      const rows = part.questions.filter((q) => q.state === state);
      return rows.length > 0 && <section key={state} data-findings={state}><h5>{title}</h5><ul>{rows.map((q) => <li key={q.questionId} data-finding={q.questionId}>
        <span>{q.label}</span> <b>{[q.answer, ...(q.others || []).map((o) => o.answer)].join(" / ")}</b>
        <q>{q.passage}</q> <small>{q.page ? `Page ${q.page}` : "Page non indiquée"}{q.article ? `, ${q.article}` : ""}{q.where ? `, ${q.where}` : ""}</small>{q.why && <small data-finding-why> {q.why}</small>}
        {(q.others || []).map((o, i) => <div key={i}><b>{o.answer}</b> <q>{o.passage}</q> <small>{o.page ? `Page ${o.page}` : "Page non indiquée"}{o.where ? `, ${o.where}` : ""}</small></div>)}</li>)}</ul></section>;
    })}
    {part.doubts?.length > 0 && <section data-findings="doubts"><h5>Calepin hésite entre plusieurs ouvrages</h5><ul>{part.doubts.map((d) => <li key={d}>{d}</li>)}</ul></section>}
    {part.rejected?.length > 0 && <details data-findings="rejected"><summary>{many(part.rejected.length, "réponse écartée au contrôle", "réponses écartées au contrôle")}</summary><ul>{part.rejected.map((q, i) => <li key={i}><span>{q.label}</span> <b>{q.answer}</b> <q>{q.passage}</q> <small>{q.why}</small></li>)}</ul></details>}
    {absent.length > 0 && <details data-findings="absent"><summary>{many(absent.length, "question cherchée deux fois, sans réponse trouvée", "questions cherchées deux fois, sans réponse trouvée")}</summary><ul>{absent.map((q) => <li key={q.questionId}>{q.label}</li>)}</ul></details>}
    {closed.length > 0 && <details data-findings="closed"><summary>{many(closed.length, "question sans objet d’après les autres réponses", "questions sans objet d’après les autres réponses")}</summary><ul>{closed.map((q) => <li key={q.questionId}>{q.label}</li>)}</ul></details>}
  </div>;
}

const title = (part) => { const asked = part.questions.filter((q) => q.state !== "closed").length, n = part.questions.filter((q) => q.answer).length; return `${many(n, "réponse", "réponses")} sur ${many(asked, "question", "questions")}`; };

export function ReadingFindings({ base, docId, stamp }) {
  const [data, setData] = useState(null), [error, setError] = useState(false);
  useEffect(() => {
    let live = true;
    apiFetch(`${base}/reading/${docId}/findings`).then((d) => live && (setData(d), setError(false))).catch(() => live && setError(true));
    return () => { live = false; };
  }, [base, docId, stamp]);
  if (error) return <p className="lr-note">Le résultat de la lecture n’a pas pu être affiché. Rechargez la page.</p>;
  if (!data || (!data.works.length && !data.project && !data.pages.length)) return null;
  const parts = [...data.works, ...(data.project ? [{ ...data.project, name: "Ensemble du projet" }] : [])];
  const { counts = {}, tables = [], unused = [] } = data;
  return <div data-reading-findings>
    <p className="lr-sum" data-reading-summary>{[many(counts.found || 0, "réponse sûre", "réponses sûres"), `${counts.confirm || 0} à confirmer`, counts.conflict ? many(counts.conflict, "contradiction", "contradictions") : null, many(counts.absent || 0, "question sans réponse", "questions sans réponse")].filter(Boolean).join(", ")}{data.complete ? "" : " (lecture en cours)"}</p>
    <Fold id="reading-answers" title="Réponses trouvées, question par question" count={many(parts.reduce((n, p) => n + p.questions.filter((q) => q.answer).length, 0), "réponse", "réponses")}>
      {parts.map((p, i) => <Fold key={`${p.number}-${i}`} id={`reading-${p.number || "projet"}`} title={[p.number, p.name].filter(Boolean).join(" ")} count={title(p)}><Questions part={p} /></Fold>)}</Fold>
    {data.complete && unused.length > 0 && <Fold id="reading-unused" title="Prescriptions générales qu’aucune réponse ne reprend" count={many(unused.length, "ligne", "lignes")}><div className="lr-find"><p>À relire : elles ne sont pas reprises dans le questionnaire.</p><ul>{unused.map((row, i) => <li key={i} data-unused-line><span>{row.text}</span> <small>{row.article}{row.page ? `, page ${row.page}` : ""}</small></li>)}</ul></div></Fold>}
    {tables.length > 0 && <Fold id="reading-tables" title="Tableaux reconnus" count={many(tables.length, "tableau", "tableaux")}><div className="lr-find"><ul>{tables.map((t, i) => <li key={i} data-read-table><b>{t.title}</b> <span>{t.kind}, {many(t.rows, "ligne", "lignes")}{t.page ? `, page ${t.page}` : ""}</span> <small>{t.columns.join(", ")}</small></li>)}</ul></div></Fold>}
    {data.pages.length > 0 && <Fold id="reading-pages" title="Fiches des pages" count={many(data.pages.length, "page", "pages")}>
      {data.pages.map((p) => <Fold key={p.page} id={`page-${p.page}`} title={`Page ${p.page} : ${p.content}`} count={many(p.items.length, "information", "informations")}>
        <div className="lr-find"><p>{p.summary}</p>{p.items.length > 0 && <ul>{p.items.map((item, i) => <li key={i} data-page-item><span>{item.kind}</span> <b>{item.value}</b> <q>{item.passage}</q></li>)}</ul>}</div></Fold>)}</Fold>}
  </div>;
}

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

/** SCAN-17, INGESTION-UX : prescriptions générales qu'aucune réponse ne reprend. On les envoie dans les généralités du CCTP, dans un ouvrage, ou on les écarte ; rien n'est ajouté sans accord. */
function Prescriptions({ rows, inside, placed = [], aside = [], works, base, docId, onDone }) {
  const [target, setTarget] = useState("");
  const [chosen, setChosen] = useState([]), [busy, setBusy] = useState(false), [note, setNote] = useState("");
  const texts = [...new Set(rows.map((r) => r.text))], picked = chosen.filter((t) => texts.includes(t));
  const send = async (list, remove, more = {}) => {
    setBusy(true); setNote("");
    try {
      const r = await apiFetch(`${base}/prescriptions`, { method: "POST", body: JSON.stringify({ attachment_id: docId, texts: list, remove, ...more }) });
      setChosen([]); setNote(more.aside ? (remove ? "Prescription remise dans la liste." : `${many(list.length, "prescription écartée", "prescriptions écartées")}. Le CCTP ne change pas.`) : more.work_id ? (remove ? "Prescription retirée de l’ouvrage." : `${many(r.count, "prescription ajoutée", "prescriptions ajoutées")} à « ${works.find((w) => w.workId === more.work_id)?.label} ».`) : remove ? "Prescription retirée du CCTP." : `${many(r.count, "prescription ajoutée", "prescriptions ajoutées")} aux généralités du lot. Régénérez le CCTP pour les y voir.`); await onDone();
    } catch (e) { setNote(e.message || "L’enregistrement n’a pas abouti. Réessayez."); } finally { setBusy(false); }
  };
  const place = (row) => <small>{row.article}{row.page ? `, page ${row.page}` : ""}</small>;
  return <div className="lr-find">
    {note && <p role="status" data-prescriptions-note>{note}</p>}
    {rows.length > 0 && <><p>Aucune question ne les reçoit. Cochez-les, puis choisissez où les écrire.</p>
      <div className={`di-bulk${picked.length ? " is-active" : ""}`}><label><input type="checkbox" data-prescriptions-all checked={picked.length === texts.length} onChange={() => setChosen(picked.length === texts.length ? [] : texts)} /> Tout sélectionner ({texts.length})</label>
        {picked.length > 0 && <><select value={target} aria-label="Où écrire ces prescriptions" data-prescriptions-target onChange={(e) => setTarget(e.target.value)}><option value="">Généralités du CCTP</option>{works.map((w) => <option key={w.workId} value={w.workId}>{w.label}</option>)}</select>
          <button type="button" className="di-btn is-primary" data-prescriptions-add disabled={busy} onClick={() => send(picked, false, target ? { work_id: target } : {})}>Ajouter ({picked.length})</button><button type="button" className="di-btn is-quiet" data-prescriptions-aside disabled={busy} onClick={() => send(picked, false, { aside: true })}>Écarter</button></>}</div>
      <ul>{rows.map((row, i) => <li key={i} data-unused-line><label><input type="checkbox" checked={chosen.includes(row.text)} onChange={() => setChosen((c) => (c.includes(row.text) ? c.filter((t) => t !== row.text) : [...c, row.text]))} /> <span>{row.text}</span></label> {place(row)}</li>)}</ul></>}
    {inside.length > 0 && <section data-findings="in-cctp"><h5>Déjà dans le CCTP</h5><ul>{inside.map((row, i) => <li key={i} data-prescription-kept><span>{row.text}</span> {place(row)} <button type="button" className="link-button" data-prescription-remove disabled={busy} aria-label={`Retirer du CCTP : ${row.text}`} onClick={() => send([row.text], true)}>Retirer</button></li>)}</ul></section>}
    {placed.length > 0 && <section data-findings="in-works"><h5>Dans un ouvrage</h5><ul>{placed.flatMap((row, i) => row.works.map((w) => <li key={`${i}-${w.workId}`} data-prescription-work={w.workId}><span>{row.text}</span> <small>{w.label}</small> <button type="button" className="link-button" disabled={busy} onClick={() => send([row.text], true, { work_id: w.workId })}>Retirer</button></li>))}</ul></section>}
    {aside.length > 0 && <Fold id={`prescriptions-aside-${docId}`} title="Prescriptions écartées" count={aside.length}><ul>{aside.map((row, i) => <li key={i} data-prescription-aside><span>{row.text}</span> <button type="button" className="link-button" disabled={busy} onClick={() => send([row.text], true, { aside: true })}>Reprendre</button></li>)}</ul></Fold>}</div>;
}

/** Résultat de la lecture longue d'un document. */
function useFindings(base, docId, stamp) {
  const [data, setData] = useState(null), [error, setError] = useState(false), [turn, setTurn] = useState(0);
  useEffect(() => {
    let live = true;
    apiFetch(`${base}/reading/${docId}/findings`).then((d) => live && (setData(d), setError(false))).catch(() => live && setError(true));
    return () => { live = false; };
  }, [base, docId, stamp, turn]);
  return { data, error, again: () => setTurn((n) => n + 1) };
}

/** Prescriptions sans question d'un document ; `onCount` remonte le nombre de lignes à traiter. */
export function DocumentPrescriptions({ base, docId, name, stamp, works, onCount, onApplied }) {
  const { data, again } = useFindings(base, docId, stamp), left = data?.complete ? data.unused.length : 0;
  const { unused = [], inCctp = [], inWorks = [], aside = [] } = data || {}, any = Boolean(data?.complete) && unused.length + inCctp.length + inWorks.length + aside.length > 0;
  useEffect(() => { onCount(docId, { left, any }); }, [docId, left, any]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!any) return null;
  return <Fold id="reading-unused" title={name} count={unused.length ? many(unused.length, "prescription à ranger", "prescriptions à ranger") : "tout est rangé"}><Prescriptions rows={unused} inside={inCctp} placed={inWorks} aside={aside} works={works} base={base} docId={docId} onDone={async () => { again(); await onApplied?.(); }} /></Fold>;
}

export function ReadingFindings({ base, docId, stamp }) {
  const { data, error } = useFindings(base, docId, stamp);
  if (error) return <p className="lr-note">Le résultat de la lecture n’a pas pu être affiché. Rechargez la page.</p>;
  if (!data || (!data.works.length && !data.project && !data.pages.length)) return null;
  const parts = [...data.works, ...(data.project ? [{ ...data.project, name: "Ensemble du projet" }] : [])];
  const { counts = {}, tables = [] } = data;
  return <div data-reading-findings>
    <p className="lr-sum" data-reading-summary>{[many(counts.found || 0, "réponse sûre", "réponses sûres"), `${counts.confirm || 0} à confirmer`, counts.conflict ? many(counts.conflict, "contradiction", "contradictions") : null, many(counts.absent || 0, "question sans réponse", "questions sans réponse")].filter(Boolean).join(", ")}{data.complete ? "" : " (lecture en cours)"}</p>
    <Fold id="reading-answers" title="Réponses trouvées, question par question" count={many(parts.reduce((n, p) => n + p.questions.filter((q) => q.answer).length, 0), "réponse", "réponses")}>
      {parts.map((p, i) => <Fold key={`${p.number}-${i}`} id={`reading-${p.number || "projet"}`} title={[p.number, p.name].filter(Boolean).join(" ")} count={title(p)}><Questions part={p} /></Fold>)}</Fold>
    {tables.length > 0 && <Fold id="reading-tables" title="Tableaux reconnus" count={many(tables.length, "tableau", "tableaux")}><div className="lr-find"><ul>{tables.map((t, i) => <li key={i} data-read-table><b>{t.title}</b> <span>{t.kind}, {many(t.rows, "ligne", "lignes")}{t.page ? `, page ${t.page}` : ""}</span> <small>{t.columns.join(", ")}</small></li>)}</ul></div></Fold>}
    {data.pages.length > 0 && <Fold id="reading-pages" title="Fiches des pages" count={many(data.pages.length, "page", "pages")}>
      {data.pages.map((p) => <Fold key={p.page} id={`page-${p.page}`} title={`Page ${p.page} : ${p.content}`} count={many(p.items.length, "information", "informations")}>
        <div className="lr-find"><p>{p.summary}</p>{p.items.length > 0 && <ul>{p.items.map((item, i) => <li key={i} data-page-item><span>{item.kind}</span> <b>{item.value}</b> <q>{item.passage}</q></li>)}</ul>}</div></Fold>)}</Fold>}
  </div>;
}

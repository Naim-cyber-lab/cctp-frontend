import { useCallback, useEffect, useMemo, useState } from "react";
import { FileSearch } from "lucide-react";
import { apiFetch } from "../api/client";
import { Fold } from "./ReviewParts";
import { SourceViewer } from "./SourceViewer";

// SCAN-09 : ce que tous les documents du projet permettent de remplir dans le questionnaire. Rien n'est écrit sans clic ; une réponse déjà saisie n'est jamais remplacée.
const many = (n, one, more) => `${n} ${n > 1 ? more : one}`;
const keyOf = (work, q, answer) => `${work}|${q}|${answer}`;

function Row({ row, workId, workLabel, chosen, toggle, names, open }) {
  const options = [row, ...(row.others || [])];
  return <li data-ready-answer={row.questionId} data-ready-state={row.state}>
    <span>{row.label}</span>
    {options.map((o, i) => { const key = keyOf(workId, row.questionId, o.answer), doc = o.documentId || row.documentId; return <div key={key + i} className="ra-option">
      <label><input type="checkbox" checked={chosen.has(key)} onChange={() => toggle(workId, row.questionId, o.answer)} /> <b>{o.answer}</b></label>
      <q>{o.passage}</q>
      <button type="button" className="ra-source" data-ready-source onClick={() => open({ attachmentId: doc, page: o.page, quote: o.passage, filename: names[doc], info: { label: row.label, value: o.answer, reading: row.state === "found" ? "Lue dans le document" : "À confirmer", reason: row.why, article: o.article, destination: ["CCTP", workLabel, row.label].filter(Boolean).join(" → ") } })}><FileSearch size={14} aria-hidden="true" /> {[names[doc] || "Document", o.page && `page ${o.page}`, o.where || o.article].filter(Boolean).join(", ")}</button>
    </div>; })}
    {row.why && <small>{row.why}</small>}
    {row.state === "conflict" && <small className="lr-note">Les documents se contredisent : choisissez la bonne valeur.</small>}
  </li>;
}

export function ReadingAnswers({ base, stamp, onApplied }) {
  const cctpId = base.split("/")[2], url = `/cctps/${cctpId}/reading-answers`;
  const [data, setData] = useState(null), [chosen, setChosen] = useState(new Set()), [busy, setBusy] = useState(false), [note, setNote] = useState(null), [source, setSource] = useState(null);
  const load = useCallback(() => apiFetch(url).then((d) => {
    setData(d);
    const parts = [...d.works, ...(d.project ? [{ ...d.project, workId: "project" }] : [])], offered = new Set(parts.flatMap((p) => [...p.sure, ...p.confirm].flatMap((r) => [r, ...(r.others || [])].map((o) => keyOf(p.workId, r.questionId, o.answer)))));
    setChosen((c) => new Set([...c].filter((k) => offered.has(k))));
  }).catch(() => setNote({ error: true, text: "Les réponses trouvées n’ont pas pu être affichées. Rechargez la page." })), [url]);
  useEffect(() => { load(); }, [load, stamp]);
  useEffect(() => { window.addEventListener("calepin:project-changed", load); return () => window.removeEventListener("calepin:project-changed", load); }, [load]);
  const parts = useMemo(() => (data ? [...data.works, ...(data.project ? [{ ...data.project, workId: "project", label: "Ensemble du projet", doubts: [] }] : [])].filter((p) => p.sure.length || p.confirm.length || p.different.length || p.doubts.length) : []), [data]);
  if (!data || (!parts.length && !note)) return null;
  const names = Object.fromEntries(data.documents.map((d) => [d.id, d.name]));
  const sure = parts.flatMap((p) => p.sure.map((r) => ({ work_id: p.workId, question_id: r.questionId, answer: r.answer })));
  // une contradiction entre documents se tranche à la main : elle n'est jamais préremplie en groupe
  const maybe = parts.flatMap((p) => p.confirm.filter((r) => r.state !== "conflict" && !r.others?.length).map((r) => ({ work_id: p.workId, question_id: r.questionId, answer: r.answer, to_confirm: true })));
  const toConfirm = parts.reduce((n, p) => n + p.confirm.length, 0);
  const toggle = (work, q, answer) => setChosen((c) => { const next = new Set(c), key = keyOf(work, q, answer), had = next.has(key); for (const k of c) if (k.startsWith(`${work}|${q}|`)) next.delete(k); if (!had) next.add(key); return next; });
  const apply = async (items) => {
    setBusy(true); setNote(null);
    try {
      const done = await apiFetch(`${url}/apply`, { method: "POST", body: JSON.stringify({ items }) });
      setNote({ text: `${many(done.written.length, "réponse ajoutée", "réponses ajoutées")} au questionnaire.${done.skipped.length ? ` ${many(done.skipped.length, "laissée de côté", "laissées de côté")} : ${[...new Set(done.skipped.map((s) => s.reason))].join(" ; ")}.` : ""}` });
      setChosen(new Set());
      window.dispatchEvent(new CustomEvent("calepin:project-changed", { detail: { projectId: cctpId } }));
      onApplied?.();
    } catch (e) { setNote({ error: true, text: e?.message || "Les réponses n’ont pas été enregistrées. Réessayez." }); } finally { setBusy(false); }
  };
  const picked = [...chosen].map((k) => { const [work_id, question_id, ...answer] = k.split("|"); return { work_id, question_id, answer: answer.join("|") }; });
  return <section className="lr ra" data-ready-answers>
    <header><div><h3>Remplir le questionnaire avec vos documents</h3>
      <p>{sure.length ? `${many(sure.length, "réponse écrite", "réponses écrites")} dans vos documents` : "Aucune réponse sûre en attente"}{toConfirm ? `, ${toConfirm} à confirmer` : ""}. Vos réponses déjà saisies ne changent pas.</p></div>
      <div className="lr-actions">
        {sure.length > 0 && <button type="button" className="di-btn is-main" data-apply-sure disabled={busy} onClick={() => apply(sure)}>Remplir {many(sure.length, "réponse sûre", "réponses sûres")}</button>}
        {maybe.length > 0 && <button type="button" className="di-btn" data-apply-maybe disabled={busy} title="Elles resteront marquées « À confirmer » dans le questionnaire" onClick={() => apply(maybe)}>Préremplir {many(maybe.length, "réponse à confirmer", "réponses à confirmer")}</button>}
        {picked.length > 0 && <button type="button" className="di-btn" data-apply-chosen disabled={busy} onClick={() => apply(picked)}>Ajouter {many(picked.length, "réponse cochée", "réponses cochées")}</button>}</div></header>
    {note && <p role={note.error ? "alert" : "status"} className={note.error ? "lr-note" : "ra-done"} data-ready-note>{note.text}</p>}
    {parts.map((p) => <Fold key={p.workId} id={`ready-${p.workId}`} title={p.label} count={[p.sure.length && many(p.sure.length, "sûre", "sûres"), p.confirm.length && `${p.confirm.length} à confirmer`].filter(Boolean).join(", ") || "à regarder"}>
      <div className="lr-find">
        {p.sure.length > 0 && <section data-ready="sure"><h5>Écrites dans vos documents</h5><ul>{p.sure.map((r) => <Row key={r.questionId} row={r} workId={p.workId} workLabel={p.workId === "project" ? "" : p.label} chosen={chosen} toggle={toggle} names={names} open={setSource} />)}</ul></section>}
        {p.confirm.length > 0 && <section data-ready="confirm"><h5>À confirmer</h5><ul>{p.confirm.map((r) => <Row key={r.questionId} row={r} workId={p.workId} workLabel={p.workId === "project" ? "" : p.label} chosen={chosen} toggle={toggle} names={names} open={setSource} />)}</ul></section>}
        {p.different.length > 0 && <section data-ready="different"><h5>Vos documents disent autre chose que votre réponse</h5><ul>{p.different.map((r) => <li key={r.questionId}><span>{r.label}</span> <b>{r.current}</b> <small>Document : {r.answer}. Votre réponse est gardée.</small><q>{r.passage}</q>{r.why && <small>{r.why}</small>}</li>)}</ul></section>}
        {p.doubts.length > 0 && <section data-ready="doubts"><h5>Calepin hésite entre plusieurs ouvrages</h5><ul>{p.doubts.map((d) => <li key={d}>{d}</li>)}</ul></section>}
        {p.absent.length > 0 && <details data-ready="absent"><summary>{many(p.absent.length, "question absente de vos documents", "questions absentes de vos documents")}</summary><ul>{p.absent.map((r) => <li key={r.questionId}>{r.label}</li>)}</ul></details>}
      </div></Fold>)}
    {data.citedMissing.length > 0 && <p data-cited-missing>Vos documents renvoient à : {data.citedMissing.join(", ")}. Ajoutez {data.citedMissing.length > 1 ? "ces documents" : "ce document"} pour compléter les réponses.</p>}
    {source && <SourceViewer cctpId={cctpId} source={source} info={source.info} onClose={() => setSource(null)} />}
  </section>;
}

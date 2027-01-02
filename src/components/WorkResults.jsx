import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowUpRight, Check, ChevronRight, FileText, Pencil, X } from "lucide-react";
import { apiFetch } from "../api/client";
import { openDeliverable } from "../utils/openDeliverable";
import { AgencyMatch } from "./AgencyMatch";
import { ChangesList } from "./DocumentChanges";
import { CorrectForm, Fold, many, shortName } from "./ReviewParts";
import "../work-results.css";

// INGESTION-UX — vue « Par ouvrage » : une ligne par ouvrage, une fiche pour tout décider. Les choix vivent dans `store`, partagé avec la vue « Par statut ».
export const SECTIONS = ["Projet", "Caractéristiques", "Performances", "Interfaces", "Cas particuliers", "Prescriptions complémentaires"];
const errorText = (e) => e?.detail?.message || (typeof e?.detail === "string" ? e.detail : "") || e?.message || "Les réponses n’ont pas été enregistrées. Réessayez.";

/** Réponses lues pour les ouvrages déjà dans le projet, et pour le projet lui-même. */
export function useReadyAnswers(projectId, stamp, onApplied) {
  const url = `/cctps/${projectId}/reading-answers`;
  const [data, setData] = useState(null), [picks, setPicks] = useState({}), [note, setNote] = useState(null), [busy, setBusy] = useState(false);
  const load = useCallback(() => apiFetch(url).then(setData).catch(() => setNote({ error: true, text: "Les réponses trouvées n’ont pas pu être affichées. Rechargez la page." })), [url]);
  useEffect(() => { load(); }, [load, stamp]);
  useEffect(() => { window.addEventListener("calepin:project-changed", load); return () => window.removeEventListener("calepin:project-changed", load); }, [load]);
  const project = data?.project ? { ...data.project, workId: "project", label: "Ensemble du projet", doubts: [] } : null;
  const parts = data ? [...data.works, ...(project ? [project] : [])] : [], works = data?.works || [];
  const names = Object.fromEntries((data?.documents || []).map((d) => [d.id, d.name]));
  // une réponse écrite noir sur blanc est cochée d'avance ; une réponse à confirmer ou contraire à la vôtre ne l'est jamais
  const pickOf = (work, row) => picks[`${work}|${row.questionId}`] ?? (row.kind === "sure" ? { answer: row.answer } : null);
  const pick = (work, q, value) => setPicks((p) => ({ ...p, [`${work}|${q}`]: value || false }));
  const rowsOf = (part) => ["sure", "confirm", "different"].flatMap((kind) => (part?.[kind] || []).map((row) => ({ ...row, kind })));
  const chosenOf = (part) => rowsOf(part).map((row) => [row, pickOf(part.workId, row)]).filter(([, p]) => p).map(([row, p]) => ({ work_id: part.workId, question_id: row.questionId, answer: p.answer, ...(p.value ? { value: p.value } : {}), ...(p.question ? { to_question: p.question } : {}), ...(p.work ? { to_work: p.work } : {}), ...(row.kind === "different" && !p.question && !p.work ? { replace: true } : {}) }));
  const send = async (path, body, done) => {
    setBusy(true); setNote(null);
    try { const r = await apiFetch(`${url}/${path}`, { method: "POST", body: JSON.stringify(body) }); setNote(done(r)); window.dispatchEvent(new CustomEvent("calepin:project-changed", { detail: { projectId } })); onApplied?.(); return true; }
    catch (e) { setNote({ error: true, text: errorText(e) }); return false; } finally { setBusy(false); }
  };
  const apply = async (items) => {
    const ok = await send("apply", { items }, (r) => ({ error: !r.written.length, text: `${many(r.written.length, "réponse ajoutée", "réponses ajoutées")} au questionnaire.${r.skipped.length ? ` ${many(r.skipped.length, "laissée de côté", "laissées de côté")} : ${[...new Set(r.skipped.map((s) => s.reason))].join(" ; ")}.` : ""}` }));
    if (ok) setPicks((p) => { const next = { ...p }; for (const i of items) delete next[`${i.work_id}|${i.question_id}`]; return next; });
    return ok;
  };
  const decide = (work, row, why, restore = false) => send("decide", { items: [{ work_id: work, question_id: row.questionId, answer: row.answer }], why, restore }, () => ({ text: restore ? "Information reprise." : why === "KEPT" ? "Votre réponse est gardée." : "Information écartée. Rien n’a changé dans le projet." }));
  const sure = parts.flatMap((p) => p.sure.map((r) => ({ work_id: p.workId, question_id: r.questionId, answer: r.answer })));
  // une contradiction entre documents ou un rattachement douteux se tranche à la main : jamais préremplis en groupe
  const maybe = parts.flatMap((p) => p.confirm.filter((r) => r.state !== "conflict" && !r.others?.length && !r.association).map((r) => ({ work_id: p.workId, question_id: r.questionId, answer: r.answer, to_confirm: true })));
  return { data, works, project, names, note, busy, pick, pickOf, rowsOf, chosenOf, apply, decide, sure, maybe };
}

/** Remplissage en une fois de tout ce que les documents disent des ouvrages existants et du projet. */
export function ReadyBar({ ready }) {
  const { sure, maybe, note, busy, apply, data } = ready;
  if (!sure.length && !maybe.length && !note) return null;
  return <div className="wo-ready" data-ready-answers>
    <div>{sure.length + maybe.length > 0 && <p>Vos documents répondent à {many(sure.length + maybe.length, "question", "questions")} du projet et de ses ouvrages existants. Vos réponses déjà saisies ne changent pas.</p>}
      {note && <p role={note.error ? "alert" : "status"} className={note.error ? "di-warn" : "wo-ok"} data-ready-note>{note.text}</p>}</div>
    <div className="di-actions">{sure.length > 0 && <button type="button" className="di-btn is-primary" data-apply-sure disabled={busy} onClick={() => apply(sure)}>Remplir {many(sure.length, "réponse sûre", "réponses sûres")}</button>}
      {maybe.length > 0 && <button type="button" className="di-btn" data-apply-maybe disabled={busy} title="Elles resteront marquées « À confirmer » dans le questionnaire" onClick={() => apply(maybe)}>Préremplir {many(maybe.length, "réponse à confirmer", "réponses à confirmer")}</button>}</div>
    {data?.citedMissing?.length > 0 && <p className="di-muted" data-cited-missing>Vos documents renvoient à : {data.citedMissing.join(", ")}. Ajoutez {data.citedMissing.length > 1 ? "ces documents" : "ce document"} pour compléter les réponses.</p>}
  </div>;
}

/** Fiche latérale : Échap ou un clic à côté la ferme, les choix restent. */
export function Fiche({ lot, title, chips, source, error, onClose, foot, children }) {
  const box = useRef(null), close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    const opener = document.activeElement; box.current?.focus({ preventScroll: true });
    const key = (e) => { if (e.key === "Escape" && !document.querySelector(".sv")) close.current(); };
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("keydown", key); if (opener?.isConnected) opener.focus({ preventScroll: true }); };
  }, []);
  return createPortal(<div className="wo-veil" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
    <section ref={box} tabIndex={-1} className="di wo-fiche" role="dialog" aria-modal="true" aria-label={title} data-work-fiche>
      <header><div><span className="di-label">{lot}</span><h3>{title}</h3><div className="wo-chips">{chips}</div>{source}</div><button type="button" className="wo-close" aria-label="Fermer la fiche" data-fiche-close onClick={onClose}><X size={20} /></button></header>
      <div className="wo-body">{error && <p className="di-warn" role="alert" data-fiche-error>{error}</p>}{children}</div>
      {foot && <footer>{foot}</footer>}
    </section></div>, document.body);
}

const SourceButton = ({ page, name, onClick, ...marks }) => <button type="button" className="link-button di-see" title={name} onClick={onClick} {...marks}><FileText size={14} aria-hidden="true" />{page ? `Page ${page}` : "Voir la source"}</button>;

/** Une information : ce que dit le projet, ce que dit le document, et la décision. Lecture et rattachement sont jugés séparément. */
export function Line({ id, label, value, current, checked, onCheck, read, association, why, passage, source, tools, editor, others, conflict, ...marks }) {
  return <li className={`wo-line${checked ? " is-on" : ""}`} data-line={id} {...marks}>
    <div className="wo-line-main">
      {conflict ? <span className="wo-dot" aria-hidden="true" /> : <input type="checkbox" checked={Boolean(checked)} aria-label={`Reprendre : ${label}`} data-line-check onChange={onCheck} />}
      <div className="wo-line-text"><span>{label}</span>
        {conflict ? <div className="wo-versus" role="radiogroup" aria-label={label}>
          <label><input type="radio" name={`c-${id}`} checked={conflict.value === "KEEP"} data-line-keep onChange={() => conflict.set("KEEP")} /><span><small>Projet actuel</small><b>{current}</b></span></label>
          <label><input type="radio" name={`c-${id}`} checked={conflict.value === "TAKE"} data-line-take onChange={() => conflict.set("TAKE")} /><span><small>Document</small><b data-line-value>{value}</b></span></label></div>
          : <b data-line-value>{value}</b>}
        {!conflict && current !== undefined && <small data-line-current>Projet actuel : {current || "non renseigné"}</small>}</div>
      <div className="wo-line-side"><em className={`wr-state is-${read === "sure" ? "ok" : read === "user" ? "ok" : "wait"}`} data-line-read={read}>{{ sure: "Écrite", user: "Corrigée par vous", check: "À confirmer", conflict: "Valeurs différentes" }[read]}</em>{association && <em className="wr-state is-wait" data-line-association>Question à vérifier</em>}</div></div>
    {(association || why) && <p className="di-warn">{association || why}</p>}
    {passage && <q className="wo-passage">{passage}</q>}
    {others}
    <div className="wo-line-tools">{source}{tools}</div>
    {editor}
  </li>;
}

const Grouped = ({ lines }) => SECTIONS.map((name) => { const own = lines.filter((l) => l.section === name); return own.length > 0 && <section key={name} className="wo-group" data-fiche-section={name}><h4>{name}</h4><ul>{own.map((l) => l.node)}</ul></section>; });
const Tool = ({ icon: Icon, children, ...rest }) => <button type="button" className="link-button" {...rest}>{Icon && <Icon size={13} aria-hidden="true" />}{children}</button>;

/** Ligne d'un ouvrage : case, nom, ce qui est trouvé, état. */
export function Row({ id, hidden, title, sub, found, chip, tone, picker, onOpen, children, ...marks }) {
  return <li hidden={hidden} className="wo-row" data-work-row={id} {...marks}><span className="wo-pick">{picker}</span>
    <button type="button" className="wo-open" data-work-open onClick={onOpen}><span><b>{title}</b>{sub && <small>{sub}</small>}<small data-work-found>{found}</small></span><em className={`di-chip ${tone}`}>{chip}</em><ChevronRight size={18} aria-hidden="true" /></button>{children}</li>;
}

/** Ouvrage lu dans les documents, pas encore dans le projet (ou peut-être déjà). `d` : brouillon commun aux deux vues. */
export function ProposalRow({ proposal, d, hidden, lotLabel, families, questions, names, onSource, openSource, busy, act, selected, onSelect, matches, open, setOpen, error, conflict }) {
  const [editing, setEditing] = useState("");
  const { form, setForm, review, suggestions, chosen, toggleSuggestion, editSuggestion, offered, left, setLeft, existing, target, setTarget, rows, ready, agency, setAgency, state, items } = d;
  const facts = items.filter((i) => !i.identity), mapped = facts.filter((i) => i.questionId || review.stateOf(i) === "CORRECT"), loose = facts.filter((i) => !mapped.includes(i));
  const sure = review.kept.length + chosen.length, open_q = new Set(suggestions.filter((s) => !chosen.includes(`${s.questionId}|${s.answer}`) && !suggestions.some((o) => o.questionId === s.questionId && chosen.includes(`${o.questionId}|${o.answer}`))).map((s) => s.questionId));
  const waiting = review.waiting.length + open_q.size, prescriptions = offered.length - offered.filter((p) => left.includes(p.text)).length;
  const sectionOf = (q) => questions?.[q]?.section || "Caractéristiques";
  const currentOf = (q) => (existing ? (rows[q]?.current ?? "") : undefined);
  const lines = mapped.map((i) => {
    const st = review.stateOf(i), decided = review.decisions[i.factId], q = decided?.question_id || i.questionId, clash = rows[q]?.state === "CONFLICT" || ["KEEP", "REPLACE"].includes(st);
    const on = ["SURE", "CONFIRM", "CORRECT", "REPLACE"].includes(st), key = `f-${i.factId}`, unsure = i.association || ["INFERRED", "CHECK"].includes(i.reliability.code);
    return { section: sectionOf(q), node: <Line key={key} id={q} data-line-fact={i.factId} label={questions?.[q]?.label || i.label} value={decided?.answer || i.answer} current={currentOf(q)} checked={on} onCheck={() => review.set(i.factId, on ? { status: "LATER" } : st === "LATER" && !unsure ? null : { status: "CONFIRM" })}
      read={st === "CORRECT" ? "user" : unsure && !i.association ? "check" : "sure"} association={st === "OPEN" ? i.association : null} why={["OPEN", "LATER"].includes(st) && !i.association ? i.explanation || i.reliability.reason : null}
      conflict={existing && clash && { value: st === "REPLACE" ? "TAKE" : st === "KEEP" ? "KEEP" : "", set: (v) => review.set(i.factId, { status: v === "TAKE" ? "REPLACE" : "KEEP" }) }}
      source={i.source && <SourceButton page={i.source.page} name={names[i.source.documentId]} onClick={() => onSource(i.factId)} />}
      tools={<><Tool icon={Pencil} data-line-edit onClick={() => setEditing(editing === key ? "" : key)}>Corriger</Tool>{st !== "REJECT" ? <Tool icon={X} data-line-reject onClick={() => review.set(i.factId, { status: "REJECT" })}>Écarter</Tool> : <span className="di-muted">Écartée</span>}{decided && <Tool data-line-undo onClick={() => review.set(i.factId, null)}>Annuler ma décision</Tool>}</>}
      editor={editing === key && <CorrectForm item={i} questions={questions} family={form.family} value={decided} onCancel={() => setEditing("")} onSave={(v) => { review.set(i.factId, v); setEditing(""); }} />} /> };
  }).concat(suggestions.map((s, n) => {
    const key = `${s.questionId}|${s.answer}`, on = chosen.includes(key), clash = existing && on && rows[s.questionId]?.state === "CONFLICT" || s.replace;
    return { section: sectionOf(s.questionId), node: <Line key={`s-${n}`} id={s.questionId} data-line-suggestion={s.questionId} label={questions?.[s.questionId]?.label || s.label} value={s.answer} current={currentOf(s.questionId)} checked={on} onCheck={() => toggleSuggestion(n)}
      read={s.edited ? "user" : s.state === "found" ? "sure" : s.state === "conflict" ? "conflict" : "check"} association={s.edited ? null : s.association} why={s.state !== "found" && !s.association && !s.edited ? s.reason : null} passage={s.passage}
      conflict={existing && clash && { value: s.replace ? "TAKE" : "", set: (v) => (v === "TAKE" ? editSuggestion(n, { replace: true }) : toggleSuggestion(n)) }}
      source={s.passage && s.documentId && <SourceButton page={s.page} name={names[s.documentId]} onClick={() => openSource({ attachmentId: s.documentId, page: s.page, quote: s.passage }, { label: s.label, value: s.answer, article: s.article })} />}
      tools={<Tool icon={Pencil} data-line-edit onClick={() => setEditing(editing === key ? "" : key)}>Corriger</Tool>}
      editor={editing === key && <CorrectForm item={{ ...s, read: s.original || s.answer }} questions={questions} family={form.family} onCancel={() => setEditing("")} onSave={(v) => { editSuggestion(n, { questionId: v.question_id, answer: v.answer, with: v.question_id === s.questionId ? s.with : {}, edited: true, original: s.original || s.answer }, true); setEditing(""); }} />} /> };
  }));
  const total = mapped.length + suggestions.length, status = existing ? "Existant" : !form.family ? "Type à préciser" : proposal.same.length ? "Existe peut-être" : "À créer";
  const sub = [proposal.phase, proposal.article && !proposal.article.includes("§") && `Article ${proposal.article}`, form.location].filter(Boolean).join(" · ");
  const found = [conflict && many(conflict.count, "conflit à résoudre", "conflits à résoudre"), sure && many(sure, "réponse sûre", "réponses sûres"), waiting && `${waiting} à confirmer`, prescriptions && many(prescriptions, "prescription", "prescriptions")].filter(Boolean).join(" · ") || "Aucune réponse trouvée";
  const origin = proposal.source && <span className="di-sub"><SourceButton page={proposal.source.page} name={names[proposal.source.documentId]} data-card-source onClick={() => onSource(proposal.sourceFactId || proposal.factIds[0])} /> {[names[proposal.source.documentId], proposal.article && !proposal.article.includes("§") && `article ${proposal.article}`].filter(Boolean).join(" · ")}</span>;
  return <Row id={proposal.id} hidden={hidden} data-work-nature={proposal.nature.code} data-work-facts={proposal.factIds.join(" ")} title={form.name} sub={sub} found={found} chip={status} tone={existing ? "is-applied" : !form.family || proposal.same.length ? "is-check" : "is-inferred"} onOpen={() => setOpen(proposal.id)}
    picker={ready ? <input type="checkbox" checked={selected} aria-label={`Sélectionner ${form.name}`} data-work-select onChange={onSelect} /> : null}>
    {open && <Fiche error={error} lot={lotLabel} title={form.name} source={origin} onClose={() => setOpen("")} chips={<><em className="di-chip is-inferred">Ouvrage identifié</em><em className={`di-chip ${existing ? "is-applied" : "is-check"}`}>{status}</em></>}
      foot={<><span data-fiche-count>{many(sure, "information sélectionnée", "informations sélectionnées")} sur {total}{prescriptions ? `, ${many(prescriptions, "prescription", "prescriptions")}` : ""}</span><div className="di-actions">
        <button type="button" className="di-btn is-quiet" data-work-reject disabled={busy} onClick={async () => { if (await act({ url: "/work-proposals/reject", body: { fact_ids: proposal.factIds }, kind: "reject", label: proposal.name })) setOpen(""); }}>Rejeter</button>
        <button type="button" className="di-btn is-primary" data-work-confirm disabled={busy || !form.family || !form.name.trim()} onClick={async () => { if (await d.submit(proposal.same.length > 0)) setOpen(""); }}><Check size={15} />{existing ? "Compléter l’ouvrage" : "Créer l’ouvrage"}</button></div></>}>
      <div className="di-form" data-work-form>
        <label>Nom de l’ouvrage<input value={form.name} maxLength={160} data-work-name onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
        <label>Type d’ouvrage<select value={form.family} data-work-family onChange={(e) => setForm({ ...form, family: e.target.value })}><option value="">Choisir…</option>{families.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}</select></label>
        <label>Localisation<input value={form.location} placeholder="Non connue" data-work-location onChange={(e) => setForm({ ...form, location: e.target.value })} /></label></div>
      <label className="di-ask">Destination de toutes ces informations<select value={target} data-work-destination-select onChange={(e) => setTarget(e.target.value)}><option value="">Créer un nouvel ouvrage</option>
        {proposal.matches.map((w) => <option key={w.workId} value={w.workId}>Compléter « {shortName(w.label)} »{proposal.same.some((s) => s.workId === w.workId) ? " (nom proche)" : ""}</option>)}</select></label>
      {!proposal.matches.length && <small className="di-muted">Aucun ouvrage de ce type dans le projet : il sera créé.</small>}
      {!existing && proposal.same.length > 0 && <p className="di-warn" data-work-duplicate>Un ouvrage au nom proche existe déjà : n’en créez un second que si c’en est bien un autre.</p>}
      {conflict && conflict.node}
      {d.merged.map((m) => <p key={m.proposal.id} className="di-muted">Inclut « {m.proposal.name} ». <button type="button" className="link-button" onClick={() => d.onUnmerge(m.proposal.id)}>Retirer</button></p>)}
      <Grouped lines={lines} />
      {offered.length + loose.length > 0 && <section className="wo-group" data-fiche-section="Prescriptions complémentaires"><h4>Prescriptions complémentaires</h4>
        {offered.length > 0 && <p className="di-muted">Gardées telles quelles dans l’article du CCTP.</p>}
        <ul>{offered.map((p) => <li key={p.text} className="wo-line" data-prescription><label className="wo-line-main"><input type="checkbox" checked={!left.includes(p.text)} onChange={() => setLeft((c) => (c.includes(p.text) ? c.filter((x) => x !== p.text) : [...c, p.text]))} /><span className="wo-line-text"><span>{p.section}{p.conditional ? " · sous condition" : ""}</span>{p.text}</span></label></li>)}
          {loose.map((i) => <li key={i.factId} className="wo-line" data-line-unmapped={i.factId}><div className="wo-line-main"><span className="wo-dot" aria-hidden="true" /><div className="wo-line-text"><span>{i.conceptLabel}</span><b>{i.read}</b><small>Aucune question ne la reçoit : gardée comme référence.</small></div></div>
            <div className="wo-line-tools">{i.source && <SourceButton page={i.source.page} onClick={() => onSource(i.factId)} />}<Tool icon={Pencil} data-line-edit onClick={() => setEditing(editing === i.factId ? "" : i.factId)}>Reporter dans une question</Tool></div>
            {editing === i.factId && <CorrectForm item={i} questions={questions} family={form.family} onCancel={() => setEditing("")} onSave={(v) => { review.set(i.factId, v); setEditing(""); }} />}</li>)}</ul></section>}
      <AgencyMatch matches={matches} chosen={agency} onChoose={setAgency} />
      <div ref={d.changesRef}><Fold id="impacts" title="Ce qui changera dans le CCTP, la DPGF et le planning" count={state.loading ? "calcul…" : many(state.data?.changes?.length || 0, "modification", "modifications")}>{form.family ? <ChangesList state={state} limit={3} /> : <p className="di-muted">Choisissez le type d’ouvrage.</p>}</Fold></div>
    </Fiche>}</Row>;
}

/** Réponses lues pour un ouvrage du projet (ou le projet) : comparer, choisir, corriger, déplacer, écarter. */
export function ReadyLines({ part, ready, questions, openSource }) {
  const [editing, setEditing] = useState(""), isProject = part.workId === "project";
  const lines = ready.rowsOf(part).map((row) => {
    const p = ready.pickOf(part.workId, row), options = [row, ...(row.others || [])], doc = (o) => o.documentId || row.documentId, many_ = options.length > 1, put = (value) => ready.pick(part.workId, row.questionId, value);
    const see = (o, key) => <SourceButton key={key} data-ready-source page={o.page} name={ready.names[doc(o)]} onClick={() => openSource({ attachmentId: doc(o), page: o.page, quote: o.passage }, { label: row.label, value: o.answer, article: o.article, reading: row.state === "found" ? "Lue dans le document" : "À confirmer", reason: row.association || row.why, destination: ["CCTP", !isProject && part.label, row.label].filter(Boolean).join(" → ") })} />;
    const moved = p && (p.question || p.work);
    return { section: isProject ? "Projet" : row.section || "Caractéristiques", node: <Line key={row.questionId} id={row.questionId} data-ready-answer={row.questionId} data-ready-state={row.state} label={row.label} value={p?.value || p?.answer || row.answer} current={row.kind === "different" ? row.current : isProject ? undefined : ""} checked={Boolean(p)}
      onCheck={() => put(p ? null : { answer: row.answer })} read={p?.value ? "user" : row.state === "conflict" ? "conflict" : row.kind === "confirm" && !row.association ? "check" : "sure"} association={moved ? null : row.association} why={row.state === "conflict" ? "Les documents se contredisent : choisissez la bonne valeur." : row.why} passage={many_ ? null : row.passage}
      conflict={row.kind === "different" && { value: p ? "TAKE" : "", set: (v) => (v === "TAKE" ? put({ answer: row.answer }) : ready.decide(part.workId, row, "KEPT")) }}
      others={<>{many_ && <div className="wo-options" role="radiogroup" aria-label={row.label}>{options.map((o, i) => <div key={o.answer + i}><label><input type="radio" name={`o-${part.workId}-${row.questionId}`} checked={p?.answer === o.answer && !p.value} onChange={() => put({ answer: o.answer })} /> <b>{o.answer}</b></label><q className="wo-passage">{o.passage}</q>{see(o, i)}</div>)}</div>}
        {moved && <p className="di-muted" data-line-moved>Ira dans {p.work ? `« ${ready.works.find((w) => w.workId === p.work)?.label} »` : ""}{p.question ? `${p.work ? ", " : ""}« ${questions?.[p.question]?.label || p.question} »` : ""}.</p>}</>}
      source={many_ ? null : see(row)}
      tools={<><Tool icon={Pencil} data-line-edit onClick={() => setEditing(editing === row.questionId ? "" : row.questionId)}>Corriger</Tool><Tool icon={X} data-line-reject disabled={ready.busy} onClick={() => ready.decide(part.workId, row, "REJECTED")}>Écarter</Tool></>}
      editor={editing === row.questionId && <>{!isProject && ready.works.length > 1 && <label className="di-ask">Ouvrage concerné<select value={p?.work || ""} data-line-work onChange={(e) => put({ ...(p || { answer: row.answer }), work: e.target.value || undefined })}><option value="">{part.label}</option>{ready.works.filter((w) => w.workId !== part.workId).map((w) => <option key={w.workId} value={w.workId}>{w.label}</option>)}</select></label>}
        <CorrectForm item={{ questionId: row.questionId, label: row.label, answer: row.answer, read: row.answer }} questions={questions} family={(p?.work && ready.works.find((w) => w.workId === p.work)?.family) || part.family} onCancel={() => setEditing("")} onSave={(v) => { put({ ...(p || {}), answer: p?.answer || row.answer, value: v.answer, question: v.question_id !== row.questionId ? v.question_id : undefined }); setEditing(""); }} /></>} /> };
  });
  return <><Grouped lines={lines} />
    {part.doubts?.length > 0 && <div className="di-warn" data-ready="doubts"><b>Calepin hésite entre plusieurs ouvrages</b><ul>{part.doubts.map((x) => <li key={x}>{x}</li>)}</ul></div>}
    {part.dismissed?.length > 0 && <Fold id={`aside-${part.workId}`} title="Informations déjà décidées" count={part.dismissed.length}><ul className="wo-plain">{part.dismissed.map((r) => <li key={r.questionId} data-aside={r.questionId}><span>{r.label} : <b>{r.answer}</b> <small>{{ KEPT: "votre réponse est gardée", MOVED: "déplacée", CORRECTED: "corrigée", REJECTED: "écartée" }[r.decision]}</small></span><Tool data-aside-restore disabled={ready.busy} onClick={() => ready.decide(part.workId, r, "REJECTED", true)}>Reprendre</Tool></li>)}</ul></Fold>}
    {part.absent?.length > 0 && <Fold id={`absent-${part.workId}`} title="Questions absentes de vos documents" count={part.absent.length}><ul className="wo-plain">{part.absent.map((r) => <li key={r.questionId}>{r.label}</li>)}</ul></Fold>}</>;
}

/** Ouvrage déjà dans le projet, que les documents peuvent compléter. */
export function ExistingRow({ part, articles = [], ready, cards, cardCount, hidden, lotLabel, questions, openSource, selected, onSelect, open, setOpen, error }) {
  const chosen = ready.chosenOf(part), { sure, confirm, different } = part, pending = sure.length + confirm.length + different.length;
  const found = [articles.length && many(articles.length, "article à reprendre", "articles à reprendre"), sure.length && many(sure.length, "réponse sûre", "réponses sûres"), confirm.length && `${confirm.length} à confirmer`, different.length && `${different.length} à comparer`, cardCount && many(cardCount, "information liée", "informations liées")].filter(Boolean).join(" · ") || "Aucune information en attente";
  const link = openDeliverable("question", { lotId: part.lotId, workId: part.workId, questionId: "Q-W01" });
  return <Row id={part.workId} hidden={hidden} data-work-existing title={part.label} found={found} chip="Existant" tone="is-applied" onOpen={() => setOpen(part.workId)}
    picker={chosen.length > 0 ? <input type="checkbox" checked={selected} aria-label={`Sélectionner ${part.label}`} data-existing-select onChange={onSelect} /> : null}>
    {open && <Fiche error={error} lot={lotLabel} title={part.label} onClose={() => setOpen("")} chips={<em className="di-chip is-applied">Ouvrage du projet</em>} source={link && <button type="button" className="link-button di-see" data-open-questionnaire onClick={link.go}><ArrowUpRight size={14} aria-hidden="true" />Ouvrir dans le questionnaire</button>}
      foot={pending > 0 && <><span data-fiche-count>{many(chosen.length, "information sélectionnée", "informations sélectionnées")} sur {pending}</span><div className="di-actions"><button type="button" className="di-btn is-primary" data-apply-chosen disabled={ready.busy || !chosen.length} onClick={() => ready.apply(chosen)}><Check size={15} />Compléter l’ouvrage</button></div></>}>
      {ready.note && <p role={ready.note.error ? "alert" : "status"} className={ready.note.error ? "di-warn" : "wo-ok"} data-fiche-note>{ready.note.text}</p>}
      {articles.length > 0 && <section className="wo-group" data-linked-articles><h4>{articles.length > 1 ? "Articles du document qui décrivent cet ouvrage" : "Article du document qui décrit cet ouvrage"}</h4><ul className="wo-plain">{articles.map((p) => <li key={p.id}><span>{[p.article && !p.article.includes("§") && p.article, p.name].filter(Boolean).join(" ")}</span><button type="button" className="di-btn" data-open-article={p.id} onClick={() => setOpen(p.id)}>Comparer et compléter</button></li>)}</ul></section>}
      <ReadyLines part={part} ready={ready} questions={questions} openSource={openSource} />
      {cards}</Fiche>}</Row>;
}

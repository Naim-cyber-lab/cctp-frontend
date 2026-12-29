import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Pencil, X } from "lucide-react";
import { apiFetch } from "../api/client";
import { ChangesList, useChanges } from "./DocumentChanges";
import { Editor } from "./ExtractedFacts";
import { CustomAnswerInput, reloadCustomQuestions, useCustomQuestions } from "./FeasibilityCustomQuestions";
import { revealField } from "./CategorySection";
import { SourceViewer } from "./SourceViewer";

const errorText = (reason) => reason?.detail?.message || (typeof reason?.detail === "string" ? reason.detail : "") || reason?.message || "L’action n’a pas abouti.";
const isFilled = (value) => value !== null && value !== undefined && value !== "" && value !== "UNKNOWN" && !(Array.isArray(value) && !value.length);
const sourceOf = (fact) => (fact.sources || []).find((source) => source.document_id);

/** Saisie dans le récapitulatif : rien n'est écrit avant « Enregistrer », la ligne ne change donc pas de filtre pendant la frappe. */
function Answer({ field, onSave, onCancel }) {
  const [value, setValue] = useState(field.value ?? ""), [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); if (!(await onSave(value))) setBusy(false); };
  return <div className="far-edit" data-far-editor>{field.input(value, setValue, { "aria-label": field.label, "data-far-input": field.path })}
    <span><button type="button" className="far-source is-main" data-far-save disabled={busy || !isFilled(value) || value === field.value} onClick={save}><Check size={14} aria-hidden="true" /> Enregistrer</button><button type="button" className="far-source" onClick={onCancel}>Annuler</button></span></div>;
}

/** Information lue dans un document, pas encore validée. Mêmes actions et mêmes calculs que la revue des documents. */
function Proposal({ fact, field, base, revision, busy, editable, act, onSource }) {
  const [editing, setEditing] = useState(false), [open, setOpen] = useState(false), review = fact.review, conflict = review.decision.code === "CONFLICT", source = sourceOf(fact);
  const [ref, state] = useChanges(open ? { url: `${base}/${fact.fact_id}/changes` } : null, `${fact.fact_id}-${revision}-${open}`);
  return <li ref={ref} className="far-row is-check" data-far-proposal={fact.fact_id} data-far-row={field.path}>
    <div className="far-go"><span className="far-q">{field.label}</span><span className="far-a" data-far-proposed>{review.fields[0]?.proposed || fact.value_label}</span>
      {conflict && <span className="far-q" data-far-current>Réponse actuelle : <b>{review.fields[0]?.current || "Non renseignée"}</b></span>}
      <span className="far-q">{review.reliability.label || (source ? "Lu dans un document" : "Proposé par Calepin")}</span></div>
    <span className="far-prov">{source && <button type="button" className="far-source" data-far-source onClick={() => onSource(fact)}>Voir la source{source.page ? `, p. ${source.page}` : ""}</button>}<button type="button" className="far-source" data-far-impacts aria-expanded={open} onClick={() => setOpen(!open)}>Conséquences</button></span>
    {open && <div className="far-edit" data-far-changes><ChangesList state={state} limit={3} /></div>}
    {editable && (editing ? <div className="far-edit"><Editor fact={fact} busy={busy} onCancel={() => setEditing(false)} onSave={async (value) => { if (await act(fact, "/arbitrate", { decision: "CORRECT", value }, `${field.label} : votre correction est enregistrée.`)) setEditing(false); }} /></div>
      : <div className="far-edit"><span><button type="button" className="far-source is-main" data-far-validate disabled={busy || Boolean(review.blocked)} onClick={() => (conflict ? act(fact, "/arbitrate", { decision: "ADOPT", value: null }, `${field.label} : réponse remplacée.`) : act(fact, "/validate", {}, `${field.label} : réponse validée.`))}><Check size={14} aria-hidden="true" /> {conflict ? "Remplacer" : "Valider"}</button>
        <button type="button" className="far-source" data-far-correct disabled={busy} onClick={() => setEditing(true)}><Pencil size={13} aria-hidden="true" /> Corriger</button>
        {conflict ? <button type="button" className="far-source" data-far-keep disabled={busy} onClick={() => act(fact, "/arbitrate", { decision: "KEEP" }, `${field.label} : réponse actuelle gardée.`)}>Garder l’actuelle</button>
          : <button type="button" className="far-source" data-far-reject disabled={busy} onClick={() => act(fact, "/reject", { reason: "NOT_RELEVANT" }, `${field.label} : proposition rejetée.`)}><X size={13} aria-hidden="true" /> Rejeter</button>}</span>{review.blocked && <small>{review.blocked}</small>}</div>)}
  </li>;
}

/** FEAS-UX : état des réponses de « Projet et programme ». Les comptes portent sur toutes les questions de la section, pas seulement sur ce qui a été lu.
 *  `fields` : [{ path, label, value, text, optional, selector, input(value, onChange, attrs), save(value) }]. */
export function ProjectAnswerReview({ projectId, fields: native, editable, settle, refresh }) {
  const base = `/cctps/${projectId}/facts`, custom = useCustomQuestions(projectId);
  const [facts, setFacts] = useState([]), [names, setNames] = useState({}), [revision, setRevision] = useState(0), [filter, setFilter] = useState("Renseignées"), [editing, setEditing] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState(""), [note, setNote] = useState(""), [viewed, setViewed] = useState(null), alive = useRef(true);
  const load = useCallback(() => apiFetch(base).then((result) => { if (alive.current) { setFacts(result.facts || []); setRevision((n) => n + 1); } }, () => {}), [base]);
  const signature = JSON.stringify(native.map((field) => field.value));
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { const timer = setTimeout(load, 900); return () => clearTimeout(timer); }, [signature, load]);   // après l'enregistrement automatique d'une réponse
  useEffect(() => { load(); window.addEventListener("calepin:feasibility-changed", load); return () => window.removeEventListener("calepin:feasibility-changed", load); }, [load]);
  const questions = (custom?.questions || []).filter((question) => question.sectionId === "project" && question.status !== "ARCHIVED").map((question) => {
    const value = custom.answers?.[question.id];
    return { path: `custom:${question.id}`, label: question.label, value, text: Array.isArray(value) ? value.join(", ") : value === true ? "Oui" : value === false ? "Non" : { TRUE: "Oui", FALSE: "Non" }[value] || value, optional: !question.required, selector: `[data-custom-question="${question.id}"]`,
      input: (now, onChange) => <CustomAnswerInput question={question} value={now === "" ? undefined : now} disabled={false} onChange={onChange} />,
      save: async (next) => { await apiFetch(`/feasibility-fields/custom-answers/${question.id}?cctp_id=${projectId}`, { method: "PUT", body: JSON.stringify({ value: next }) }); await reloadCustomQuestions(projectId); } };
  });
  const about = (path) => facts.filter((fact) => fact.destination?.fieldId === path);
  const fields = [...native, ...questions].map((field) => ({ ...field, filled: isFilled(field.value), applied: about(field.path).find((fact) => fact.applicationStatus?.status === "APPLIED" && sourceOf(fact)), proposals: about(field.path).filter((fact) => ["TO_VALIDATE", "CONFLICT"].includes(fact.review?.decision?.code)) }));
  const groups = { Renseignées: fields.filter((field) => field.filled), Documents: fields.filter((field) => field.filled && field.applied), "À vérifier": fields.flatMap((field) => field.proposals.map((fact) => ({ field, fact }))), "À compléter": fields.filter((field) => !field.filled) };
  const done = groups.Renseignées.length, total = fields.filter((field) => field.filled || !field.optional).length, optional = groups["À compléter"].filter((field) => field.optional).length;
  const act = async (fact, path, body, message) => {
    setBusy(true); setError(""); setNote("");
    try {
      if (settle && !(await settle())) throw new Error("Votre dernière saisie n’a pas pu être enregistrée. Réessayez.");
      await apiFetch(`${base}/${fact.fact_id}${path}`, { method: "POST", body: JSON.stringify(body) });
      await refresh(); await load();
      window.dispatchEvent(new CustomEvent("calepin:feasibility-changed"));
      window.dispatchEvent(new CustomEvent("calepin:project-changed", { detail: { projectId } }));   // mêmes suites que dans la revue des documents
      if (alive.current) setNote(message);
      return true;
    } catch (reason) { if (alive.current) setError(errorText(reason)); return false; } finally { if (alive.current) setBusy(false); }
  };
  const answer = async (field, value) => { setError(""); setNote(""); try { await field.save(value); if (alive.current) { setEditing(""); setNote(`${field.label} : réponse enregistrée.`); } return true; } catch (reason) { if (alive.current) setError(errorText(reason)); return false; } };
  const goTo = (field) => {
    if (!field.selector) { window.dispatchEvent(new CustomEvent("calepin:open-general-info", { detail: { field: "city" } })); return; }
    const node = document.querySelector(field.selector); if (!node) return;
    revealField(node);
    setTimeout(() => {
    node.scrollIntoView({ block: "center", behavior: "smooth" });
    const box = node.closest("label, .canon-field, [data-canon-field]") || node; box.classList.add("far-hit"); setTimeout(() => box.classList.remove("far-hit"), 2200);
    (node.matches("input, textarea, select, button") ? node : node.querySelector("input, textarea, select, button"))?.focus({ preventScroll: true }); }, 60);   // le temps d'ouvrir la section
  };
  const source = viewed && sourceOf(viewed);
  return <details className="far" data-feas-main-answer-review onToggle={(event) => { if (event.currentTarget.open && !Object.keys(names).length) apiFetch(`/cctps/${projectId}/attachments`).then((rows) => alive.current && setNames(Object.fromEntries((Array.isArray(rows) ? rows : rows.items || []).map((row) => [String(row.id), row.filename]))), () => {}); }}>
    <summary><span className="far-title">Projet et programme : vos réponses</span>{groups["À vérifier"].length > 0 && <em className="far-badge is-check" data-far-to-check>{groups["À vérifier"].length} à vérifier</em>}<span className="far-progress" data-far-progress aria-label={`${done} réponses renseignées sur ${total}`}><span className="far-track"><i style={{ width: `${total ? Math.round((done / total) * 100) : 0}%` }} /></span>{done}/{total} renseignées</span></summary>
    <div className="far-filters" role="group" aria-label="Filtrer les réponses">{Object.entries(groups).map(([label, rows]) => <button key={label} type="button" className={`far-filter${filter === label ? " is-active" : ""}`} aria-pressed={filter === label} data-far-filter={label} onClick={() => { setFilter(label); setEditing(""); }}>{label === "Documents" ? "Issues de documents" : label}<span>{rows.length}</span></button>)}</div>
    {error && <p className="far-note is-error" role="alert">{error}</p>}<div aria-live="polite">{note && <p className="far-note" data-far-note>{note}</p>}</div>
    {!groups[filter].length ? <p className="muted far-empty">{{ "À vérifier": "Aucune proposition à vérifier pour ces questions.", "À compléter": "Toutes les questions ont une réponse.", Documents: "Aucune réponse ne vient d’un document." }[filter] || "Aucune réponse pour l’instant."}</p>
      : filter === "À vérifier" ? <ul className="far-list">{groups[filter].map(({ field, fact }) => <Proposal key={fact.fact_id} fact={fact} field={field} base={base} revision={revision} busy={busy} editable={editable} act={act} onSource={setViewed} />)}</ul>
        : <ul className="far-list">{groups[filter].map((field) => <li key={field.path} className="far-row" data-far-row={field.path}>
          <button type="button" className="far-go" data-far-go onClick={() => goTo(field)} title="Aller au champ"><span className="far-q">{field.label}{field.optional && !field.filled && ", facultative"}</span><span className={`far-a${field.filled ? "" : " is-empty"}`}>{field.filled ? field.text || String(field.value) : field.proposals.length ? "Une réponse est proposée" : "À compléter"}</span></button>
          <span className="far-prov">{field.filled && field.applied && <><em className="far-badge">Issue d’un document</em><button type="button" className="far-source" data-feas-source onClick={() => setViewed(field.applied)}>Voir la source{sourceOf(field.applied).page ? `, p. ${sourceOf(field.applied).page}` : ""}</button></>}
            {field.proposals.length > 0 && <button type="button" className="far-source" data-far-see onClick={() => setFilter("À vérifier")}>Voir la proposition</button>}
            {editable && !field.filled && editing !== field.path && <button type="button" className="far-source" data-far-answer onClick={() => { setNote(""); setEditing(field.path); }}>Répondre</button>}</span>
          {editing === field.path && <Answer field={field} onSave={(value) => answer(field, value)} onCancel={() => setEditing("")} />}
        </li>)}</ul>}
    {filter === "À compléter" && optional > 0 && <p className="muted far-empty">Les questions facultatives ne comptent pas dans la progression.</p>}
    {source && <SourceViewer cctpId={projectId} source={{ attachmentId: source.document_id, page: source.page || null, quote: source.excerpt || "", filename: names[String(source.document_id)] }} onClose={() => setViewed(null)} />}
  </details>;
}

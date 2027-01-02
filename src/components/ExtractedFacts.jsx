import { Changes, count as countText } from "./Differences";
import { fieldChanges } from "./FeasibilityImpactPanel";
import { openDeliverable, openTarget } from "../utils/openDeliverable";
import { ArrowUpRight, Check, ChevronDown, FileText, Layers, ListChecks, Loader2, Pencil, RotateCcw, Search, Sparkles, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiFetch, getWorkSuggestions } from "../api/client";
import { SourceViewer } from "./SourceViewer";
import { DocumentReview } from "./DocumentReview";
import { AnalysisProgress } from "./AnalysisProgress";
import { isReading, isShown, LongReadings, useReadings } from "./LongReading";
import { ChangesList, Utility, useChanges } from "./DocumentChanges";
import { isUnknownWork } from "./SourceRef";
import { Fold, TargetPicker, incoherent } from "./ReviewParts";
import { DocumentPrescriptions, ReadingFindings } from "./ReadingFindings";
import { splitProposals, WorkCandidates } from "./WorkCandidates";
import { ReadyBar, ReadyLines, useReadyAnswers } from "./WorkResults";
import { CategorySection, CategoryTools } from "./CategorySection";
import { CompareSources } from "./CompareSources";
import { conflictGroups, found, GENERAL_KINDS, statusOf } from "../utils/ingestionStatus";
import "../extracted-facts.css";
import "./document-ingestion.css";

// 1042 — ingestion documentaire : l'utilisateur valide une information métier, Calepin gère son exploitation. Aucun code interne, contrat ni statut technique à l'écran
// (la trace développeur reste disponible par l'API /facts/trace). Trois notions séparées : fiabilité de la lecture, décision, application effective.
const errorText = (error) => error?.detail?.message || (typeof error?.detail === "string" ? error.detail : "") || error?.message || "Une erreur est survenue";
const DOC_TYPES = [["CCTP", "CCTP"], ["NOTICE", "Notice"], ["DPGF", "DPGF / bordereau"], ["ESTIMATE", "Estimation"], ["QUOTE", "Devis"], ["TECHNICAL_SHEET", "Fiche technique"], ["REPORT", "Rapport / étude"], ["PROGRAM", "Programme"], ["OTHER", "Autre"]];
const READABLE = /\.(pdf|docx|txt|xlsx)$/i;
const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;

function Field({ field, applied }) {
  const link = field.workId ? openDeliverable("question", { lotId: field.lotId, workId: field.workId, questionId: field.questionId }) : openDeliverable("field", { fieldKey: field.feasibilityKey });
  return <div className="di-field" data-field={field.questionId || field.label}>
    <span className="di-path">{[field.module, field.lot, field.work].filter(Boolean).join(" › ")}</span><b data-field-label>{field.label}</b>
    {applied ? <span data-field-current>{field.current || "Non renseigné"}</span>
      : field.same ? <span data-field-same>Déjà renseigné : {field.current}</span>
      : <span><span className="di-old" data-field-current>{field.current || "Non renseigné"}</span> → <span className="di-new" data-field-proposed>{field.proposed}</span></span>}
    {link && <button type="button" className="link-button" data-field-link onClick={link.go}>{link.label}</button>}
  </div>;
}

export function Editor({ fact, busy, onSave, onCancel }) {
  const [value, setValue] = useState(fact.options ? (fact.value?.data ?? fact.options[0].value) : (fact.value?.data ?? ""));
  const [unit, setUnit] = useState(fact.value?.unit || "");
  const long = !fact.options && fact.datatype !== "QUANTITY" && String(value).length > 60;
  const save = () => onSave(fact.datatype === "QUANTITY" ? { type: "QUANTITY", data: Number(String(value).replace(",", ".")), unit } : { type: fact.datatype, data: value });
  return <div className="di-form" data-fact-editor>
    <label>Valeur corrigée{fact.options ? <select value={value} onChange={(e) => setValue(e.target.value)}>{fact.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
      : long ? <textarea rows={3} value={value} onChange={(e) => setValue(e.target.value)} /> : <input value={value} onChange={(e) => setValue(e.target.value)} />}</label>
    {fact.datatype === "QUANTITY" && <label>Unité<input value={unit} onChange={(e) => setUnit(e.target.value)} /></label>}
    <div className="di-actions"><button type="button" className="di-btn is-primary" data-fact-save disabled={busy || String(value).trim() === ""} onClick={save}><Check size={15} />Enregistrer</button><button type="button" className="di-btn is-quiet" onClick={onCancel}>Annuler</button></div></div>;
}

const rereads = new Map();   // une seule relecture à la fois par projet, même si l'écran se charge deux fois
const reread = (base) => { if (!rereads.has(base)) rereads.set(base, apiFetch(`${base}/restructure`, { method: "POST", body: "{}" }).finally(() => rereads.delete(base))); return rereads.get(base); };

const pageOf = (source) => (source?.page ? `page ${source.page}` : null);
const changeCount = (state) => (state.loading ? "calcul…" : state.data?.changes?.length ? plural(state.data.changes.length, "modification", "modifications") : "aucune");

const READING = { EXPLICIT: "Lue dans le document", INFERRED: "Déduite du document", CHECK: "Lecture peu sûre", USER: "Saisie par vous" };
const fieldLink = (field) => !field ? null : field.workId ? openDeliverable("question", { lotId: field.lotId, workId: field.workId, questionId: field.questionId }) : field.feasibilityKey ? openDeliverable("field", { fieldKey: field.feasibilityKey }) : null;
const destinationOf = (fact) => { const x = fact.review.fields[0]; return x ? [x.module, x.lot, x.work, x.label].filter(Boolean).join(" → ") : ""; };
const docSource = (fact) => fact.sources?.find((s) => s.document_id);

/** Confirmer ou corriger sans quitter le document. */
function SourceDecision({ fact, busy, onValidate, onCorrect }) {
  const [editing, setEditing] = useState(false);
  return editing ? <Editor fact={fact} busy={busy} onSave={onCorrect} onCancel={() => setEditing(false)} />
    : <><button type="button" className="di-btn is-primary" data-source-validate disabled={busy} onClick={onValidate}><Check size={15} />Valider</button><button type="button" className="di-btn" data-source-correct disabled={busy} onClick={() => setEditing(true)}><Pencil size={14} />Corriger</button></>;
}
const shortWork = (name) => (name.length > 46 ? `${name.slice(0, 45)}…` : name);

/** Accès unique à la source : même libellé et même vue partout (ING-UX-05). */
function SeeSource({ fact, ctx }) {
  const source = docSource(fact);
  return source ? <button type="button" className="link-button di-see" data-view-source={fact.fact_id} title={ctx.names[String(source.document_id)] || "Document"} onClick={() => ctx.onSource(fact.fact_id)}><FileText size={14} aria-hidden="true" />Voir la source{source.page ? ` · page ${source.page}` : ""}</button> : null;
}

/** ING-UX-02 : désignation, valeur, destination, statut et actions ; le reste s'ouvre à la demande. */
function FactCard({ fact, ctx, selectable, selected, onSelect, hidden }) {
  const { base, busy, revision } = ctx;
  const r = fact.review, status = statusOf(fact), loose = r.isWork;
  const [editing, setEditing] = useState(false), [more, setMore] = useState(false);
  const [targets, setTargets] = useState([]), [picking, setPicking] = useState(false);
  const [ref, state] = useChanges({ url: `${base}/${fact.fact_id}/changes` }, `${fact.fact_id}-${revision}`);
  const field = r.fields[0], where = loose ? (isUnknownWork(fact.scope?.id) ? "Ouvrage à préciser" : fact.scope.id) : field ? [field.module, field.work || field.lot, field.label !== fact.label && field.label].filter(Boolean).join(" · ") : "";
  return <li className="di-card di-fact" hidden={hidden} data-fact={fact.fact_id} data-fact-concept={fact.concept_id} data-decision={r.decision.code} data-reliability={r.reliability.code}>
    <div className="di-head">
      {selectable && <input type="checkbox" checked={selected} aria-label={`Sélectionner ${fact.label}`} data-fact-select onChange={onSelect} />}
      <div><p className="di-line"><span>{fact.label}</span> <b className="di-value" data-fact-value>{fact.value_label}</b></p>
        <p className="di-sub">{where && <span data-fact-destination>{where}</span>}<em className="di-reading" data-fact-reliability>{READING[r.reliability.code] || r.reliability.label}</em>{GENERAL_KINDS[fact.context?.kind] && <em className="di-reading" data-fact-role>{GENERAL_KINDS[fact.context.kind]}</em>}<SeeSource fact={fact} ctx={ctx} /></p></div>
      <em className={`di-chip is-${status.tone === "todo" ? "check" : status.tone === "error" ? "failed" : "kept"}`} data-card-status>{status.label}</em></div>
    {r.reliability.code === "CHECK" && r.reliability.reason && <p className="di-warn">{r.reliability.reason}</p>}
    {field?.current && !field.same && !r.blocked && <p className="di-muted">Valeur actuelle du projet : {field.current}</p>}
    {picking && <TargetPicker base={base} factIds={[fact.fact_id]} value={targets} onChange={setTargets} revision={revision} />}
    <div className="di-details" hidden={!more} ref={ref}>
      {r.reliability.code === "INFERRED" && r.reliability.reason && <p className="di-warn">{r.reliability.reason}</p>}
      {r.blocked ? <p className="di-muted" data-fact-blocked>{r.blocked}</p> : <div className="di-block">{r.fields.map((f, i) => <Field key={i} field={f} />)}</div>}
      {docSource(fact)?.excerpt && <blockquote className="di-quote" data-fact-excerpt>{docSource(fact).excerpt}</blockquote>}
      {state.data?.utility?.why && <p className="di-muted" data-fact-why>{state.data.utility.why}</p>}
      <Fold id="impacts" title="Utilité et conséquences métier" count={loose || r.blocked ? null : changeCount(state)}><Utility utility={state.data?.utility} />{(state.loading || state.error || state.data?.changes?.length > 0 || (!loose && !r.blocked)) && <ChangesList state={state} limit={3} />}</Fold></div>
    {editing ? <Editor fact={fact} busy={busy} onCancel={() => setEditing(false)} onSave={async (value) => { if (await ctx.decide(fact, "CORRECT", value)) setEditing(false); }} />
      : <div className="di-actions">
        {loose ? (picking ? <button type="button" className="di-btn is-primary" disabled={busy || !targets.length} data-attach-confirm onClick={() => ctx.act({ url: "/work-proposals/attach-to", body: { fact_ids: [fact.fact_id], lot_id: targets[0].lotId, work_id: targets[0].workId, decisions: { [fact.fact_id]: { status: "CONFIRM" } }, accept_incoherence: incoherent(targets[0]) }, kind: "attach" })}><Check size={15} />Rattacher à cet ouvrage</button>
          : <button type="button" className="di-btn is-primary" disabled={busy} data-attach-open onClick={() => setPicking(true)}>Choisir l’ouvrage concerné</button>)
          : <button type="button" className="di-btn is-primary" disabled={busy} data-fact-validate onClick={() => ctx.validate(fact, state.data?.changes || [])}><Check size={15} />{r.blocked ? "Garder comme référence" : "Valider"}</button>}
        <button type="button" className="di-btn" disabled={busy} data-fact-edit onClick={() => setEditing(true)}><Pencil size={14} />Corriger</button>
        <button type="button" className="di-btn is-quiet" disabled={busy} data-fact-reject onClick={() => ctx.reject(fact)}><X size={14} />Rejeter</button>
        <button type="button" className="di-btn is-quiet di-more-btn" data-card-details aria-expanded={more} onClick={() => setMore(!more)}>{more ? "Réduire" : "Détails"}<ChevronDown size={15} aria-hidden="true" /></button></div>}
  </li>;
}

const originText = (origin, names) => !origin ? "" : origin.kind === "DOCUMENT" || origin.documentId ? `${names[String(origin.documentId)] || "Document"}${origin.page ? ` · page ${origin.page}` : ""}` : origin.kind === "USER" ? "Saisie par vous" : "Déjà enregistrée dans le projet";

/** Conséquences de la valeur choisie, montrées avant toute confirmation. */
function ChoiceEffects({ fact, ctx }) {
  const [ref, state] = useChanges({ url: `${ctx.base}/${fact.fact_id}/changes` }, `${fact.fact_id}-${ctx.revision}`);
  return <div ref={ref} className="di-effects" data-conflict-effects><b>Si vous retenez « {fact.value_label} »</b><ChangesList state={state} limit={3} /></div>;
}

/** ING-UX-04 : un seul encadré par conflit ; choisir, comparer, puis confirmer. Rien n'est appliqué sans ce choix. */
function ConflictCard({ group, ctx, hidden }) {
  const first = group.facts[0], field = first.review.fields[0], conflict = group.facts.map((f) => f.review.conflict).find(Boolean);
  const current = conflict?.current || field?.current, origin = conflict?.currentOrigin || { kind: "PROJECT" };
  const [choice, setChoice] = useState(""), [compare, setCompare] = useState(false);
  const picked = group.facts.find((f) => f.fact_id === choice), name = `conflict-${group.key}`;
  const pages = group.facts.map((f) => `${docSource(f)?.document_id}|${docSource(f)?.page}`), samePage = new Set(pages).size < pages.length;
  const sources = [...(origin.documentId ? [{ key: "current", title: "Valeur actuelle", value: current, source: { attachmentId: origin.documentId, page: origin.page, quote: origin.excerpt || "", filename: ctx.names[String(origin.documentId)] } }] : []),
    ...group.facts.filter(docSource).map((f) => { const s = docSource(f); return { key: f.fact_id, title: READING[f.review.reliability.code], value: f.value_label, source: { attachmentId: s.document_id, page: s.page, quote: s.excerpt || "", filename: ctx.names[String(s.document_id)] } }; })];
  return <li className="di-card is-conflict" hidden={hidden} data-conflict={group.key}>
    <div className="di-head"><div><span className="di-label">{[field?.module, field?.work].filter(Boolean).join(" · ")}</span><h4>{field?.label || first.label}</h4></div><em className="di-chip is-failed" data-card-status>Conflit documentaire</em></div>
    <p className="di-muted">{current && group.facts.length === 1 ? "Le document ne dit pas la même chose que votre projet. Quelle valeur faut-il garder ?" : "Plusieurs valeurs différentes ont été lues. Laquelle faut-il retenir ?"}</p>
    <div className="di-radios" role="radiogroup" aria-label={field?.label || first.label}>
      {current && <label className="di-radio" data-conflict-current><input type="radio" name={name} checked={choice === "KEEP"} onChange={() => setChoice("KEEP")} /><span><b>{current}</b><small data-conflict-origin>Valeur actuelle · {originText(origin, ctx.names)}</small></span></label>}
      {group.facts.map((f) => <div key={f.fact_id} className="di-radio" data-conflict-option={f.fact_id} data-fact={f.fact_id}><label><input type="radio" name={name} checked={choice === f.fact_id} onChange={() => setChoice(f.fact_id)} />
        <span><b data-conflict-proposed>{f.value_label}</b><small>{READING[f.review.reliability.code]}</small>{samePage && docSource(f)?.excerpt && <q>{docSource(f).excerpt}</q>}</span></label><SeeSource fact={f} ctx={ctx} /></div>)}
      <label className="di-radio" data-conflict-other><input type="radio" name={name} checked={choice === "OTHER"} onChange={() => setChoice("OTHER")} /><span><b>Autre valeur</b><small>La saisir vous-même</small></span></label></div>
    {compare && <CompareSources cctpId={ctx.base.split("/")[2]} items={sources} />}
    {picked && <ChoiceEffects key={choice} fact={picked} ctx={ctx} />}
    {choice === "KEEP" && <p className="di-muted" data-conflict-effects>Rien ne change dans le projet. L’autre valeur reste dans l’historique.</p>}
    {choice === "OTHER" ? <Editor fact={first} busy={ctx.busy} onCancel={() => setChoice("")} onSave={(value) => ctx.correctConflict(group.facts, value)} />
      : <div className="di-actions"><button type="button" className="di-btn is-primary" data-conflict-adopt disabled={ctx.busy || !choice} onClick={() => (choice === "KEEP" ? ctx.keep(group.facts) : ctx.decide(picked, "ADOPT"))}><Check size={15} />{choice === "KEEP" ? "Garder la valeur actuelle" : "Retenir cette valeur"}</button>
        {sources.length > 0 && <button type="button" className="di-btn" data-conflict-compare aria-expanded={compare} onClick={() => setCompare(!compare)}>{compare ? "Masquer les sources" : sources.length > 1 ? "Comparer les sources" : "Lire le passage"}</button>}</div>}
  </li>;
}

/** 1047 : après validation, chaque conséquence réelle a son propre lien, calculée par les moteurs du projet. */
function Consequences({ field, ctx }) {
  const [open, setOpen] = useState(false), [state, setState] = useState(null), project = ctx.base.replace(/\/facts$/, "");
  const url = field.workId ? `${project}/question-impacts/${encodeURIComponent(field.questionId)}/consequences?target=${encodeURIComponent(field.workId)}&rules=false` : field.feasibilityKey ? `${project}/feasibility/field-consequences/${encodeURIComponent(field.feasibilityKey)}` : null;
  useEffect(() => { if (!open || !url) return undefined; let live = true; setState(null); apiFetch(url).then((d) => live && setState({ modules: (d.now || fieldChanges(d, "now")).filter((m) => m.changes.length) })).catch((e) => live && setState({ error: errorText(e) })); return () => { live = false; }; }, [open, url, ctx.revision]);
  if (!url) return null;
  const link = (module, c) => (c.nature === "REMOVED" ? null : openDeliverable(module, module === "cctp" ? { lotId: field.lotId, text: c.fullAfter, where: c.where } : { ...c, lotId: field.lotId }));
  return <div className="di-consequences"><button type="button" className="di-accordion" data-fact-consequences aria-expanded={open} onClick={() => setOpen(!open)}><ChevronDown size={15} aria-hidden="true" className="di-chevron" />Conséquences métier{state?.modules ? <span className="di-count">{state.modules.reduce((n, m) => n + m.changes.length, 0)}</span> : null}</button>
    {open && (!state ? <p className="di-muted">Calcul…</p> : state.error ? <p className="di-muted" role="alert">{state.error}</p> : !state.modules.length ? <p className="di-muted" data-no-consequence>L’information est bien enregistrée dans ce champ. Aucun texte, poste ou activité du projet n’en dépend pour le moment : rien d’autre ne change.</p>
      : state.modules.map((m) => <div key={m.module} className="di-block di-impact-group" data-consequence-module={m.module}><h5>{m.title}<small>{countText(m.changes)}</small></h5><Changes changes={m.changes} module={m.module} link={link} /></div>))}</div>;
}

/** 1055 : carte compacte d'une information validée — la valeur d'abord, la destination en second, les conséquences repliées. */
function DoneCard({ fact, ctx, hidden }) {
  const r = fact.review, field = r.fields[0], status = statusOf(fact);
  const [targets, setTargets] = useState([]), [picking, setPicking] = useState(false), [creating, setCreating] = useState(null);   // 1067 : créer l'ouvrage depuis l'information
  const code = r.application.code, attachable = code === "INCOMPLETE" && !r.blocked;
  const where = field ? [field.module, field.work || field.lot].filter(Boolean).join(" · ") : r.module;
  const link = fieldLink(field);
  const attach = async () => {   // une prescription générale peut être rattachée à plusieurs ouvrages compatibles à la fois
    for (const t of targets) {
      if (!(await ctx.act({ url: "/work-proposals/attach-to", body: { fact_ids: [fact.fact_id], lot_id: t.lotId, work_id: t.workId, decisions: { [fact.fact_id]: { status: "CONFIRM" } }, accept_incoherence: incoherent(t) }, kind: "attach" }))) return;
    }
    setPicking(false); setTargets([]);
  };
  return <li className={`di-done is-${status.tone}`} hidden={hidden} data-fact={fact.fact_id} data-fact-concept={fact.concept_id} data-application={code}>
    <div className="di-done-head"><span className="di-done-where" data-fact-destination>{where}</span><em className={`di-chip is-${code.toLowerCase()}`} data-fact-application>{status.label}</em></div>
    <b className="di-done-label">{field?.label || fact.label}</b>
    <p className="di-done-value" data-fact-value>{fact.value_label}</p>
    {code === "FAILED" && <div className="di-warn" role="alert" data-fact-failed><p>Vous l’avez validée, mais la valeur n’est pas présente dans le projet : l’enregistrement n’a pas abouti, ou elle a été effacée depuis.{destinationOf(fact) ? ` Destination : ${destinationOf(fact)}.` : ""}</p>
      <div className="di-actions"><button type="button" className="di-btn is-primary is-small" disabled={ctx.busy} data-fact-retry onClick={() => ctx.decide(fact, "ADOPT")}><RotateCcw size={14} />Réessayer</button><button type="button" className="di-btn is-small" disabled={ctx.busy} data-fact-abandon onClick={() => ctx.reject(fact)}>Ne pas l’appliquer</button></div></div>}
    {code === "CHANGED" && <p className="di-muted">La valeur a été modifiée depuis dans le projet : c’est la valeur du projet qui compte.</p>}
    {attachable && <div className="di-done-attach" data-fact-attach>
      <p className="di-muted">Information validée, mais aucun ouvrage destinataire n’a encore été identifié.</p>
      {picking ? <><TargetPicker base={ctx.base} factIds={[fact.fact_id]} value={targets} onChange={setTargets} multiple revision={ctx.revision} />
        <div className="di-actions"><button type="button" className="di-btn is-primary" disabled={ctx.busy || !targets.length} data-attach-confirm onClick={attach}><Check size={15} />{targets.length > 1 ? `Rattacher aux ${targets.length} ouvrages` : "Rattacher"}</button><button type="button" className="di-btn is-quiet" onClick={() => { setPicking(false); setTargets([]); }}>Annuler</button></div></>
        : creating ? <div className="di-create" data-create-work-form>
          <label>Nom de l’ouvrage<input data-create-work-name value={creating.name} onChange={(e) => setCreating({ ...creating, name: e.target.value })} /></label>
          <label>Type d’ouvrage<select data-create-work-family value={creating.family} onChange={(e) => setCreating({ ...creating, family: e.target.value })}><option value="">Choisir…</option>{ctx.families.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></label>
          <label>Localisation <small className="di-muted">(facultative)</small><input data-create-work-location value={creating.location} onChange={(e) => setCreating({ ...creating, location: e.target.value })} /></label>
          <p className="di-muted" data-create-work-effects>Conséquences : l’ouvrage est créé dans le questionnaire avec ce type, cette information lui est appliquée avec sa source, et l’article CCTP correspondant apparaîtra à la prochaine rédaction du lot (prescription à compléter selon les caractéristiques disponibles).</p>
          <div className="di-actions"><button type="button" className="di-btn is-primary" data-create-work-confirm disabled={ctx.busy || !creating.name.trim() || !creating.family} onClick={async () => { if (await ctx.act({ url: "/work-candidates/create", body: { fact_ids: [fact.fact_id], name: creating.name.trim(), family: creating.family, location: creating.location.trim() || null, decisions: { [fact.fact_id]: { status: "CONFIRM" } } }, kind: "create" })) setCreating(null); }}><Check size={15} />Créer l’ouvrage et rattacher l’information</button><button type="button" className="di-btn is-quiet" onClick={() => setCreating(null)}>Annuler</button></div></div>
        : <div className="di-actions"><button type="button" className="di-btn is-primary" disabled={ctx.busy} data-attach-open onClick={() => setPicking(true)}>Rattacher à un ouvrage existant</button><button type="button" className="di-btn" disabled={ctx.busy} data-create-work-open onClick={() => setCreating({ name: field?.work || "", family: ctx.families.find((x) => x.id === field?.family)?.id || "", location: "" })}>Créer un nouvel ouvrage</button></div>}</div>}
    {!attachable && code === "INCOMPLETE" && r.blocked && <p className="di-muted">{r.blocked}</p>}
    <div className="di-done-actions">
      <SeeSource fact={fact} ctx={ctx} />
      {link && code !== "INCOMPLETE" && <button type="button" className="di-btn is-small" data-field-link onClick={link.go}><ArrowUpRight size={14} aria-hidden="true" />Voir le champ</button>}
      {code === "APPLIED" && field && <Consequences field={field} ctx={ctx} />}</div>
  </li>;
}

function DoneRow({ fact, ctx, hidden }) {
  const r = fact.review, source = fact.sources?.find((s) => s.document_id), rejected = r.decision.code === "REJECTED";
  return <li className="di-row" hidden={hidden} data-fact={fact.fact_id} data-fact-concept={fact.concept_id} data-application={r.application.code}>
    <div><b>{fact.label}</b> <span data-fact-value>{fact.value_label}</span>{!rejected && r.fields[0]?.work ? <small> · {r.fields[0].work}</small> : null}</div>
    <em className={`di-chip is-${r.application.code.toLowerCase()}`} data-fact-application>{rejected ? r.decision.label : r.application.label}</em>
    {!rejected && r.fields[0] && <Field field={r.fields[0]} applied />}
    {r.application.code === "APPLIED" && r.fields[0] && <Consequences field={r.fields[0]} ctx={ctx} />}
    {!rejected && r.application.code === "INCOMPLETE" && <span className="di-muted">{r.blocked || "Choisissez l’ouvrage concerné pour l’appliquer."}</span>}
    {source && <SeeSource fact={fact} ctx={ctx} />}
  </li>;
}

function Balance({ counts }) {
  const tiles = [[counts.feasibilityFields || 0, "Champs du projet renseignés"], [counts.cctpAnswers || 0, "Réponses préremplies"], [counts.worksCreated || 0, "Ouvrages créés"], [Math.max(0, (counts.worksFilled || 0) - (counts.worksCreated || 0)), "Ouvrages complétés"]];
  return <div className="di-tiles" data-balance>{tiles.map(([n, label]) => <div key={label} className="di-tile"><b>{n}</b><span>{label}</span></div>)}</div>;
}

const COVERAGE_SORT = { general: "Prescriptions générales", norms: "Normes et réglementation", admin: "Administratif ou titre de chapitre" };
/** 1061 (phase D) : rapport de couverture du document choisi, calculé sans IA. Replié par défaut. */
function CoverageReport({ base, docId, revision, reading }) {
  const [open, setOpen] = useState(false), [data, setData] = useState(null);
  useEffect(() => { if (!open) return undefined; let live = true; setData(null); apiFetch(`${base}/coverage/${docId}`).then((d) => live && setData(d)).catch((e) => live && setData({ error: e?.detail || e?.message || "Rapport indisponible" })); return () => { live = false; }; }, [open, base, docId, revision]);
  return <details className="di-more" data-coverage-report open={open} onToggle={(e) => setOpen(e.currentTarget.open)}><summary>Détail de la lecture du document</summary>
    {!data ? <p className="di-muted">Calcul…</p> : data.error ? <p className="di-warn" role="alert">{String(data.error)}</p> : <div className="di-coverage">
      <ul>
        <li data-coverage-pages><b>{data.pages.read}/{data.pages.total}</b> pages lues{data.pages.unreadable.length > 0 && <> · <span className="di-warn-text">non exploitables : p. {data.pages.unreadable.join(", ")}</span></>}</li>
        <li data-coverage-works><b>{data.works.answered}/{data.works.total}</b> ouvrages lus avec au moins une réponse</li>
        {data.works.custom > 0 && <li data-coverage-custom><b>{data.works.custom}</b> {data.works.custom > 1 ? "prestations" : "prestation"} sans questionnaire : le texte est repris en entier dans « Ouvrages identifiés »</li>}
        {data.general.articles > 0 && <li data-coverage-general><b>{data.general.lines}</b> {data.general.lines > 1 ? "prescriptions" : "prescription"} dans {plural(data.general.articles, "article général", "articles généraux")}{data.general.inCctp > 0 ? `, dont ${data.general.inCctp} dans le CCTP` : ""}. {data.canChoose ? "Vous pouvez choisir celles à ajouter au CCTP dans « Prescriptions générales »." : "Vous pourrez les choisir après la lecture complète du document."}</li>}
        {data.norms + data.admin > 0 && <li data-coverage-aside>À part, sans réponse attendue : {[data.norms && plural(data.norms, "article de normes ou de réglementation", "articles de normes ou de réglementation"), data.admin && plural(data.admin, "clause administrative ou titre de chapitre", "clauses administratives ou titres de chapitre")].filter(Boolean).join(", ")}</li>}
        <li data-coverage-facts><b>{data.facts.total}</b> informations trouvées par la première analyse · {data.facts.toCheck} à vérifier{data.facts.withoutDestination > 0 && <> · <span data-coverage-unmapped>{data.facts.withoutDestination} sans question correspondante (conservées)</span></>}</li>
      </ul>
      {data.works.silent.length > 0 && <div className="di-warn" data-coverage-silent><b>{plural(data.works.silent.length, "ouvrage n’a donné aucune réponse", "ouvrages n’ont donné aucune réponse")}</b><ul className="di-coverage-list">{data.works.silent.map((w, k) => <li key={k}><b>{w.number}</b> {w.title} <small>{w.phase ? `${w.phase} · ` : ""}p. {w.page}</small></li>)}</ul></div>}
      {!data.longReading && <p className="di-muted" data-coverage-short>La lecture complète de ce document n’est pas faite : elle peut trouver plus de réponses.</p>}
      {data.others.length > 0 && <details data-coverage-others><summary>Voir les autres articles ({data.others.length})</summary><ul className="di-coverage-list">{data.others.map((a, k) => <li key={k}><b>{a.number}</b> {a.title} <small className="di-muted">p. {a.page} · {COVERAGE_SORT[a.sort]}</small></li>)}</ul></details>}
      <small className="di-muted">{data.note}</small></div>}
    {open && reading?.local?.works?.done > 0 && <ReadingFindings base={base} docId={docId} stamp={`${reading.local.works.done}-${reading.local.pages.done}`} />}
  </details>;
}

/** 1070 : suivi document par document de l'analyse (état réel de chaque tâche). */
const RUN_LABEL = { waiting: "En attente", running: "En cours", done: "Analysé", error: "Erreur" };
function DocQueue({ docs, onRetry, running }) {
  const done = docs.filter((d) => d.state === "done").length, found = docs.reduce((n, d) => n + (d.found || 0), 0);
  return <div className="di-queue" data-doc-queue>
    <p className="di-queue-head"><b data-doc-queue-done>{done}/{docs.length}</b> document{docs.length > 1 ? "s" : ""} analysé{done > 1 ? "s" : ""}{found > 0 && <> · <b>{found}</b> information{found > 1 ? "s" : ""} trouvée{found > 1 ? "s" : ""}</>}{running ? "" : " · analyse terminée"}</p>
    <ul>{docs.map((d) => <li key={d.id} className={`is-${d.state}`} data-doc-run={d.id} data-doc-run-state={d.state}>
      <b>{d.filename}</b>
      <small>{d.state === "done" ? (d.found ? `${d.found} information${d.found > 1 ? "s" : ""} extraite${d.found > 1 ? "s" : ""}` : "Aucune information exploitable") : d.state === "running" ? (d.page && d.pages ? `Page ${d.page}/${d.pages}` : "Lecture en cours") : d.state === "error" ? d.error || "Analyse impossible" : "En attente de traitement"}</small>
      <em className={`di-chip is-${d.state}`}>{RUN_LABEL[d.state] || d.state}</em>
      {d.state === "error" && onRetry && <button type="button" className="di-btn" data-doc-run-retry onClick={() => onRetry(d.id)}>Relancer ce document</button>}</li>)}</ul></div>;
}

const GROUP = { todo: ["conflicts", "failed", "todo", "works", "answers", "loose", "later"], done: ["kept", "done", "closed"], free: ["general", "reference"] };
const ORDER = ["conflicts", "failed", "todo", "works", "answers", "loose", "later", "kept", "done", "general", "reference", "closed"];
const NO_FILTER = { module: "", lot: "", work: "", doc: "", reading: "" };
const MODES = [["work", "Par ouvrage", Layers], ["status", "Par statut", ListChecks]];
const VIEWS = [["todo", "À traiter"], ["all", "Tout"], ["done", "Traité"]];

export function ExtractedFacts({ project, documents = [], onOpenCctpQuestionnaire = () => {}, onOpenWork = null, onNavigate = null }) {
  const base = `/cctps/${project.id}/facts`;
  const readable = useMemo(() => documents.filter((d) => !d.archived && READABLE.test(d.filename || "")), [documents]);
  const names = useMemo(() => Object.fromEntries(documents.map((d) => [String(d.id), d.filename])), [documents]);
  const [data, setData] = useState(null);
  const [proposals, setProposals] = useState(null);
  const [agencyMatches, setAgencyMatches] = useState({});
  const [revision, setRevision] = useState(0);
  const [docId, setDocId] = useState(""), [docType, setDocType] = useState("CCTP");
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [report, setReport] = useState(null), [sending, setSending] = useState(false), [autoRun, setAutoRun] = useState(null);   // 1074 : analyse automatique en cours (état réel de la tâche)
  const memory = `calepin:ingestion2:${project.id}`;   // vue, filtres et catégories gardés pendant la navigation
  const [seen] = useState(() => { try { return JSON.parse(sessionStorage.getItem(memory)) || {}; } catch { return {}; } });
  const [view, setView] = useState(seen.view || "todo"), [query, setQuery] = useState(seen.query || ""), [cats, setCats] = useState(seen.cats || {});
  const [mode, setMode] = useState(seen.mode || "work"), [drafts] = useState(() => new Map()), [passage, setPassage] = useState(null), [unplaced, setUnplaced] = useState({}), [targets, setTargets] = useState({});   // targets : ouvrage du projet que complète chaque ouvrage lu
  const [filter, setFilter] = useState({ ...NO_FILTER, ...seen.filter }), [moreFilters, setMoreFilters] = useState(false);
  const root = useRef(null);
  useEffect(() => { try { sessionStorage.setItem(memory, JSON.stringify({ mode, view, query, cats, filter })); } catch { /* sans mémoire, l'écran marche quand même */ } }, [memory, mode, view, query, cats, filter]);
  const [selection, setSelection] = useState([]);
  const [merged, setMerged] = useState({}), [promoted, setPromoted] = useState([]);
  const [viewing, setViewing] = useState(null);
  const [rereading, setRereading] = useState(false);
  const [auto, setAuto] = useState({ count: 0, total: 0 });   // réponses de l'analyse automatique (écran de revue intégré)

  const load = useCallback(async () => {
    try {
      let next = await apiFetch(base);
      if (next?.application?.pending > 0) { try { await apiFetch(`${base}/apply`, { method: "POST", body: "{}" }); next = await apiFetch(base); } catch { /* l'écran reste utilisable */ } }
      if (next?.toRestructure?.length) { setData(next); setRereading(true); try { await reread(base); next = await apiFetch(base); } catch { /* lecture seule : l'écran reste utilisable */ } finally { setRereading(false); } }   // 1046 : document déjà analysé, relu avec sa structure
      const works = await apiFetch(`${base}/work-proposals`).catch(() => null);
      setData(next); setProposals(works); setRevision((n) => n + 1);
      return next;
    } catch (e) { setError(errorText(e)); return null; }
  }, [base]);
  useEffect(() => { load(); }, [load]);
  // BIB-06 : ouvrages équivalents de l'agence, cherchés après l'affichage ; sans réponse, la revue des documents reste complète
  const wanted = (proposals?.proposals || []).map((p) => p.id).join(" ");
  useEffect(() => {
    if (!wanted) return undefined;
    let live = true;
    getWorkSuggestions(project.id).then((found) => live && setAgencyMatches(found.works || {}), () => {});
    return () => { live = false; };
  }, [wanted, project.id]);
  useEffect(() => { if (!docId && readable.length) setDocId(String(readable[0].id)); }, [readable, docId]);
  useEffect(() => { const on = (e) => setAuto({ count: Number(e.detail?.count) || 0, total: Number(e.detail?.total) || 0 }); window.addEventListener("calepin:high-candidates", on); return () => window.removeEventListener("calepin:high-candidates", on); }, []);

  const run = async (action, describe) => {
    setBusy(true); setError(""); setReport(null);
    try {
      const result = await action();
      const before = data?.ingestion?.counts || {};
      const next = await load();
      window.dispatchEvent(new CustomEvent("calepin:feasibility-changed"));
      window.dispatchEvent(new CustomEvent("calepin:project-changed", { detail: { projectId: project.id } }));   // questionnaire, CCTP, DPGF : à jour sans recharger la page
      setReport(describe?.(result, before, next?.ingestion?.counts || {}) || null);
      return true;
    } catch (e) { setError(errorText(e)); return false; } finally { setBusy(false); }
  };
  const send = (path, body) => apiFetch(`${base}${path}`, { method: "POST", body: JSON.stringify(body || {}) });
  const { readings, act: actReading, refresh: refreshReadings } = useReadings(base, (id, r) => {   // SCAN-01 : lecture terminée, même si elle a été lancée avant d'ouvrir cette page
    const found = r.result || {};
    run(async () => found, () => ({ title: !found.created && !found.unchanged ? "Analyse terminée : aucune information exploitable dans ce document." : found.created ? `Analyse terminée : ${plural(found.created, "nouvelle information", "nouvelles informations")}.` : "Analyse terminée : rien de nouveau, tout était déjà connu.", lines: [names[id]].filter(Boolean) }));
  }, () => { apiFetch(`${base}/work-proposals`).then(setProposals, () => {}); });   // SCAN-06 : réponses d'un ouvrage de plus, sans recharger le reste
  const readStamp = Object.values(readings).map((r) => `${r.local?.state || ""}${r.local?.works?.done || 0}`).join("-"), readyAnswers = useReadyAnswers(project.id, readStamp, load);
  const extracting = sending || isReading(readings[docId]);
  const extract = async () => {
    setSending(true); setError(""); setReport(null);
    try { await actReading("", { attachment_id: docId, document_type: docType, domains: ["PROJECT", "BUILDING", "OUVRAGE", "PERFORMANCE"] }); }
    catch (e) { setError(errorText(e)); } finally { setSending(false); }
  };
  const validate = (fact, changes = []) => run(() => send(`/${fact.fact_id}/validate`), (r) => ({ title: r.applied_now > 0 ? `${fact.label} enregistrée dans le projet.` : `${fact.label} validée, sans modification du projet.`, lines: [], changes: r.applied_now > 0 ? changes : [] }));
  const decide = (fact, decision, value = null) => run(() => send(`/${fact.fact_id}/arbitrate`, { decision, value }), (r) => ({ title: r.applied_now > 0 ? `${fact.label} : votre choix est enregistré dans le projet.` : `${fact.label} : votre choix est noté, le projet n’est pas modifié.`, lines: [] }));
  const keep = (facts) => run(async () => { for (const f of facts) await send(`/${f.fact_id}/arbitrate`, { decision: "KEEP" }); }, () => ({ title: "Valeur actuelle conservée, rien n’a été modifié.", lines: [] }));
  const correctConflict = (list, value) => run(async () => { const r = await send(`/${list[0].fact_id}/arbitrate`, { decision: "CORRECT", value }); for (const f of list.slice(1)) await send(`/${f.fact_id}/reject`, { reason: "NOT_RELEVANT" }); return r; }, () => ({ title: `${list[0].label} : votre valeur est enregistrée. Les valeurs écartées restent dans l’historique.`, lines: [] }));
  const reject = (fact) => run(() => send(`/${fact.fact_id}/reject`, { reason: "NOT_RELEVANT" }), () => ({ title: `${fact.label} rejetée, rien n’a été modifié.`, lines: [] }));
  const act = ({ url, body, kind, label }, changes = 0, preview = null) => run(() => send(url, body), (r) => kind === "createMany" ? { title: `${plural(r.created.length, "ouvrage créé", "ouvrages créés")} dans le questionnaire.`, lines: [...r.created.map((w) => w.label), ...r.skipped.map((w) => `Non créé : ${w.name} — ${w.reason}`)], open: r.created[0] ? { lotId: r.created[0].lotId, workId: r.created[0].workId, questionId: r.created[0].firstMissing?.id || "Q-W01" } : null }
    : kind === "attachMany" ? { title: `${plural(r.attached.length, "prestation rattachée", "prestations rattachées")} aux ouvrages concernés.`, lines: [...r.attached.map((a) => `${a.name} → ${a.works.join(", ")}`), ...r.skipped.map((s) => `Non rattachée : ${s.name} — ${s.reason}`)] }
    : kind === "reject" ? { title: `« ${label} » rejeté, rien n’a été créé.`, lines: [] }
    : kind === "keep" ? { title: `« ${label} » est conservée dans le projet, avec sa source.`, lines: ["Aucun livrable n’est modifié : Calepin n’a pas de questionnaire pour elle."] }
    : kind === "defer" ? { title: `« ${label} » est gardée pour plus tard.`, lines: [] }
    : kind === "mark" ? null
    : { title: kind === "create" ? `Ouvrage « ${r.label} » créé dans le questionnaire.` : `Ouvrage « ${r.label} » complété.`,
        lines: [kind === "create" ? plural(r.applied || 0, "information enregistrée", "informations enregistrées") : plural(r.written?.length || 0, "question renseignée", "questions renseignées"), changes ? plural(changes, "modification dans les livrables", "modifications dans les livrables") : "", r.conflicts?.length ? `${plural(r.conflicts.length, "conflit", "conflits")} à résoudre` : "", r.later?.length ? `${plural(r.later.length, "réponse reste", "réponses restent")} à confirmer dans le questionnaire` : "", r.also?.length ? `Ajoutée aussi à : ${r.also.map((w) => w.label).join(", ")}` : "", r.progress ? `${r.progress.answered} questions renseignées sur ${r.progress.total}` : "", r.referenceOnly ? `${plural(r.referenceOnly, "information gardée", "informations gardées")} comme référence` : ""].filter(Boolean),
        // les liens mènent à l'ouvrage réellement créé : l'aperçu portait un identifiant provisoire
        changes: r.workId && preview?.workId ? JSON.parse(JSON.stringify(preview.changes || []).split(preview.workId).join(r.workId)) : [],
        open: r.workId ? { lotId: r.lotId, workId: r.workId, questionId: r.later?.find((l) => l.questionId)?.questionId || r.firstMissing?.id || "Q-W01" } : null });

  const facts = useMemo(() => (data?.facts || []).filter((f) => f.review && f.knowledge_status === "KNOWN"), [data]);
  const inProposal = useMemo(() => new Set((proposals?.proposals || []).flatMap((p) => p.factIds)), [proposals]);
  // Une seule répartition : catégories, vues et compteurs en découlent tous.
  const sourceDoc = (f) => String(docSource(f)?.document_id || "");
  const matches = (f) => { const x = f.review.fields[0] || {}; return (!filter.module || f.review.module === filter.module) && (!filter.lot || x.lot === filter.lot) && (!filter.work || x.work === filter.work) && (!filter.doc || sourceDoc(f) === filter.doc) && (!filter.reading || f.review.reliability.code === filter.reading) && (!query.trim() || found(query, f.label, f.value_label, x.label, x.work, f.scope?.id, docSource(f)?.excerpt)); };
  const factById = useMemo(() => Object.fromEntries((data?.facts || []).map((f) => [f.fact_id, f])), [data]);
  const showsWork = (p) => (!filter.module || filter.module === "CCTP") && (!filter.lot || !proposals?.lotLabel || proposals.lotLabel === filter.lot) && (!filter.work || p.name === filter.work) && (!filter.doc || String(p.source?.documentId || p.source?.document_id || "") === filter.doc) && (!filter.reading || (p.factIds || []).some((id) => factById[id]?.review?.reliability?.code === filter.reading)) && (!query.trim() || found(query, p.name, p.location, p.body, p.text, p.natureLabel, p.nature?.label, (p.items || []).map((i) => [i.label, i.answer, i.read])));
  const by = facts.filter((f) => f.review.decision.code === "VALIDATED" || f.review.decision.code === "REJECTED" || !inProposal.has(f.fact_id)).reduce((acc, f) => { (acc[statusOf(f).category] ||= []).push(f); return acc; }, {});
  const pick = (id) => by[id] || [];
  const conflicts = conflictGroups(pick("conflicts")), todo = pick("todo"), done = pick("done"), failed = pick("failed"), unattached = pick("loose");
  const split = splitProposals(proposals, merged, promoted), groupMatches = (g) => g.facts.some(matches);
  const size = { conflicts: conflicts.filter(groupMatches).length, works: split.works.filter(showsWork).length, loose: split.loose.filter(showsWork).length + unattached.filter(matches).length, later: split.later.filter(showsWork).length, answers: 0, kept: split.kept.filter(showsWork).length };
  for (const id of ["failed", "todo", "done", "general", "reference", "closed"]) size[id] = pick(id).filter(matches).length;
  // INGESTION-UX : les mêmes informations, rangées par ouvrage. Une information liée à un ouvrage du projet va dans sa fiche ; les autres décrivent le projet.
  const workOf = (f) => f.review.fields[0]?.workId || "", linked = (id) => ({ conflicts: conflicts.filter((g) => workOf(g.facts[0]) === id && groupMatches(g)), failed: failed.filter((f) => workOf(f) === id && matches(f)), todo: todo.filter((f) => workOf(f) === id && matches(f)), done: done.filter((f) => workOf(f) === id && matches(f)) });
  const openOf = (l) => l.conflicts.length + l.failed.length + l.todo.length;
  const known = Object.fromEntries(readyAnswers.works.map((w) => [w.workId, w])), EMPTY = { sure: [], confirm: [], different: [], absent: [], dismissed: [], doubts: [], kept: 0 };
  const articles = (id) => split.works.filter((p) => (targets[p.id] ?? p.same[0]?.workId) === id);
  const rowMatches = (part) => (!filter.module || filter.module === "CCTP") && (!filter.work || part.label === filter.work) && (!filter.doc || readyAnswers.rowsOf(part).some((r) => String(r.documentId) === filter.doc)) && (!filter.reading || readyAnswers.rowsOf(part).some((r) => (r.kind === "sure" ? "EXPLICIT" : "INFERRED") === filter.reading)) && (!query.trim() || found(query, part.label, readyAnswers.rowsOf(part).map((r) => [r.label, r.answer, r.passage])));
  const existingWorks = [...new Set([...(proposals?.works || []).map((w) => w.workId), ...Object.keys(known)])].map((id) => { const w = (proposals?.works || []).find((x) => x.workId === id); return { ...EMPTY, workId: id, lotId: w?.lotId, label: w?.label, lotLabel: w?.lotLabel, ...known[id] }; })
    .map((p) => { const l = linked(p.workId), waiting = p.sure.length + p.confirm.length + p.different.length; return { ...p, waiting, has: articles(p.workId).length + waiting + p.dismissed.length + p.kept + openOf(l) + l.done.length > 0, visible: articles(p.workId).some(showsWork) || openOf(l) + l.done.length > 0 || rowMatches(p) }; }).filter((p) => p.has);
  // un article qui décrit un ouvrage du projet s'ouvre depuis cet ouvrage : il ne fait pas une seconde ligne
  const isLinked = (p) => inFiche.has(targets[p.id] ?? p.same[0]?.workId);
  const inFiche = new Set(existingWorks.map((p) => p.workId)), ofProject = (list) => list.filter((f) => !inFiche.has(workOf(f)) && matches(f));
  // conflit sur un ouvrage lu, pas encore créé : il se tranche dans la fiche de cet ouvrage
  const conflictOwner = (g) => split.works.find((p) => g.facts.some((f) => p.factIds.includes(f.fact_id)) || (p.inConflict && g.facts.some((f) => [f.scope?.id, f.review.fields[0]?.work].includes(p.name))));
  const conflictsOf = (p) => conflicts.filter((g) => !inFiche.has(workOf(g.facts[0])) && conflictOwner(g)?.id === p.id);
  const projectPart = readyAnswers.project && readyAnswers.rowsOf(readyAnswers.project).length + readyAnswers.project.dismissed.length > 0 && rowMatches(readyAnswers.project) ? readyAnswers.project : null;
  const general = { conflicts: conflicts.filter((g) => !inFiche.has(workOf(g.facts[0])) && !conflictOwner(g) && groupMatches(g)), failed: ofProject(failed), todo: ofProject(todo), done: ofProject(done) }, projectWaiting = projectPart ? readyAnswers.rowsOf(projectPart).length : 0;
  const answerParts = [...existingWorks.filter((p) => p.waiting && rowMatches(p)), ...(projectWaiting ? [projectPart] : [])];
  size.answers = answerParts.reduce((n, p) => n + readyAnswers.rowsOf(p).length, 0);
  const unplacedCount = Object.values(unplaced).reduce((a, b) => a + b.left, 0), anyPrescription = Object.values(unplaced).some((u) => u.any);
  const sum = (ids) => ids.reduce((n, id) => n + size[id], 0);
  const total = { todo: sum(GROUP.todo), done: sum(GROUP.done), all: sum([...GROUP.todo, ...GROUP.done, ...GROUP.free]) };
  const inView = (id) => size[id] > 0 && (view === "all" || GROUP[view].includes(id));
  // ING-UX-07 : tout est fermé à l'arrivée, et rien ne s'ouvre tout seul après une décision
  const section = (id, count) => ({ id, count, open: Boolean(cats[id]), hidden: mode === "work" ? false : !inView(id), onToggle: (key) => setCats((c) => ({ ...c, [key]: !c[key] })) });
  const setAllCats = (value) => setCats((c) => ({ ...c, ...Object.fromEntries([...(mode === "work" ? ["project", "prescriptions", "loose", ...existingWorks.map((p) => `lot-${p.lotId}`), `lot-${proposals?.lotId}`] : [...ORDER.filter(inView), "prescriptions"]), "auto"].map((id) => [id, value])) }));
  const goTo = (id) => { setView(GROUP.done.includes(id) ? "done" : "todo"); setCats((c) => ({ ...c, [id]: true })); setTimeout(() => root.current?.querySelector(`[data-category="${id}"]`)?.scrollIntoView({ block: "start", behavior: "smooth" }), 60); };
  // seule exception : un lien qui mène à une information ou à un conflit précis ouvre sa section
  useEffect(() => {
    const reveal = (e) => {
      if (mode !== "status") { setMode("status"); setTimeout(() => window.dispatchEvent(new CustomEvent("calepin:reveal-fact", { detail: e.detail })), 150); return; }   // le lien vise une information précise : la vue par statut les montre toutes
      const id = e.detail?.factId, node = id && root.current?.querySelector(`[data-fact="${id}"]`), cat = node ? node.closest("[data-category]")?.dataset.category : e.detail?.conflict ? (conflicts.length ? "conflicts" : "auto") : null;
      if (!cat) return;
      setQuery(""); setFilter(NO_FILTER); if (cat !== "auto" && !GROUP[view]?.includes(cat) && view !== "all") setView("all"); setCats((c) => ({ ...c, [cat]: true }));
      setTimeout(() => (node?.isConnected ? node : root.current?.querySelector(cat === "conflicts" ? "[data-conflict]" : `[data-category="${cat}"]`))?.scrollIntoView({ block: "center" }), 80);
    };
    window.addEventListener("calepin:reveal-fact", reveal); return () => window.removeEventListener("calepin:reveal-fact", reveal);
  });
  const eligible = todo.filter((f) => !f.review.isWork && f.review.reliability.code !== "CHECK" && matches(f));
  const chosen = selection.filter((id) => eligible.some((f) => f.fact_id === id));
  const validateSelection = () => run(async () => {
    const result = await send("/validate-selection", { fact_ids: chosen });
    setSelection([]);
    return result;
  }, (r, before, after) => ({ title: `${plural(r.validated.length, "information validée", "informations validées")}.`, lines: [`${Math.max(0, (after.feasibilityFields || 0) - (before.feasibilityFields || 0))} champ(s) du projet renseigné(s)`, `${Math.max(0, (after.cctpAnswers || 0) - (before.cctpAnswers || 0))} question(s) préremplie(s)`, r.skipped.length ? `${plural(r.skipped.length, "information laissée", "informations laissées")} de côté : à vérifier une par une` : ""].filter(Boolean) }));

  const options = (get) => [...new Set(facts.filter((f) => f.review.decision.code !== "REJECTED").map(get).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr"));
  const main = [["module", "Tous les modules", options((f) => f.review.module).map((o) => [o, o])], ["work", "Tous les ouvrages", [...new Set([...options((f) => f.review.fields[0]?.work), ...split.works.map((p) => p.name), ...existingWorks.map((p) => p.label)])].map((o) => [o, shortWork(o)])]];
  const others = [["lot", "Tous les lots", options((f) => f.review.fields[0]?.lot).map((o) => [o, o])], ["doc", "Tous les documents", options(sourceDoc).map((id) => [id, names[id] || "Document"])], ["reading", "Toutes les lectures", options((f) => f.review.reliability.code).map((o) => [o, READING[o] || o])]].filter(([, , list]) => list.length > 1);
  const otherCount = others.filter(([key]) => filter[key]).length, filtered = Boolean(query.trim()) || Object.values(filter).some(Boolean);
  const counters = [["conflicts", "Conflits", "error"], ["todo", "À vérifier", "warn"], ["works", "Ouvrages identifiés", "info"], ["done", "Validées", "ok"]];
  const counts = data?.ingestion?.counts || {};
  const reviewable = [...conflicts.flatMap((g) => g.facts), ...todo, ...done].filter(matches).filter((f) => f.sources?.some((s) => s.document_id && (s.page || s.excerpt)));
  const ctx = { base, busy: busy || rereading, names, revision, works: proposals?.works || [], families: proposals?.families || [], onOpenWork, onNavigate, onSource: (id) => setViewing({ id, from: id, opener: document.activeElement, top: document.activeElement?.getBoundingClientRect().top }), validate, decide, keep, reject, act, correctConflict };
  const viewed = viewing && facts.find((f) => f.fact_id === viewing.id), src = viewed?.sources?.find((s) => s.document_id), at = viewed ? reviewable.findIndex((f) => f.fact_id === viewed.fact_id) : -1;
  const viewedStatus = viewed && statusOf(viewed), viewedPending = viewed && viewedStatus.category === "todo" && !viewed.review.isWork && !inProposal.has(viewed.fact_id);
  const closeSource = async (action) => { if (await action()) setViewing(null); };
  const toggle = (id) => setSelection((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  const openSource = (source, info) => setPassage({ ...source, filename: names[String(source.attachmentId)], info });
  // les mêmes cartes servent aux deux vues : une seule façon de valider, corriger ou écarter
  const cards = (l) => <>{l.conflicts.length > 0 && <ul className="di-list">{l.conflicts.map((g) => <ConflictCard key={g.key} group={g} ctx={ctx} />)}</ul>}
    {l.failed.length > 0 && <ul className="di-done-list">{l.failed.map((f) => <DoneCard key={f.fact_id} fact={f} ctx={ctx} />)}</ul>}
    {l.todo.length > 0 && <ul className="di-list">{l.todo.map((f) => <FactCard key={f.fact_id} fact={f} ctx={ctx} selectable={eligible.length > 1 && eligible.includes(f)} selected={chosen.includes(f.fact_id)} onSelect={() => toggle(f.fact_id)} />)}</ul>}
    {l.done.length > 0 && <Fold id="linked-done" title="Informations déjà validées" count={l.done.length}><ul className="di-done-list">{l.done.map((f) => <DoneCard key={f.fact_id} fact={f} ctx={ctx} />)}</ul></Fold>}</>;
  const applyPart = (part) => { const n = readyAnswers.chosenOf(part); return n.length > 0 && <div className="di-actions"><button type="button" className="di-btn is-primary" data-apply-part={part.workId} disabled={readyAnswers.busy} onClick={() => readyAnswers.apply(n)}><Check size={15} />Ajouter {plural(n.length, "réponse cochée", "réponses cochées")} au questionnaire</button></div>; };
  const projectOpen = openOf(general) + projectWaiting, projectShown = projectOpen + general.done.length + (projectPart ? 1 : 0) > 0;
  const identified = split.works.filter((p) => showsWork(p) && !isLinked(p)).length + existingWorks.filter((p) => p.visible).length;
  const waitingTotal = total.todo;
  const readDocs = Object.entries(readings).filter(([id, r]) => names[id] && r.local?.works?.done > 0);
  const generalCards = ["general", "reference"].map((id) => pick(id).filter(matches));
  const prescriptions = <CategorySection {...section("prescriptions", unplacedCount + (mode === "work" ? generalCards.flat().length : 0))} hidden={!(anyPrescription || (mode === "work" && generalCards.flat().length))} title="Prescriptions générales et complémentaires" tone="ref" data-prescription-group>
    {readDocs.map(([id, r]) => <DocumentPrescriptions key={id} base={base} docId={id} name={names[id]} stamp={`${r.local.works.done}-${revision}`} works={proposals?.works || []} onCount={(doc, n) => setUnplaced((u) => (u[doc]?.left === n.left && u[doc]?.any === n.any ? u : { ...u, [doc]: n }))} onApplied={load} />)}
    {mode === "work" && generalCards[0].length > 0 && <ul className="di-list">{generalCards[0].map((f) => <FactCard key={f.fact_id} fact={f} ctx={ctx} />)}</ul>}
    {mode === "work" && generalCards[1].length > 0 && <Fold id="no-field" title="Informations sans champ dans Calepin" count={generalCards[1].length}><p className="di-muted">Les valider ne modifie rien dans le projet.</p><ul className="di-list">{generalCards[1].map((f) => <FactCard key={f.fact_id} fact={f} ctx={ctx} />)}</ul></Fold>}</CategorySection>;

  return <section ref={root} className="di" data-extracted-facts aria-label="Informations lues dans vos documents">
    <header className="di-top"><div><h2>Ingestion documentaire</h2><p>Vérifiez, validez : rien n’est enregistré sans votre accord.</p></div></header>
    <div className="di-doc" data-doc-card><FileText size={22} aria-hidden="true" />
      <div className="di-doc-main"><select value={docId} onChange={(e) => setDocId(e.target.value)} disabled={busy || !readable.length} aria-label="Document à analyser">{readable.length ? readable.map((d) => <option key={d.id} value={d.id}>{d.filename}</option>) : <option value="">Aucun document lisible</option>}</select>
        <small data-doc-state>{!docId ? "Importez un document PDF, Word, Excel ou texte." : extracting ? "Analyse en cours…" : facts.some((f) => sourceDoc(f) === docId) ? "Document analysé" : "Document pas encore analysé"}</small></div>
      <select className="di-doc-type" value={docType} onChange={(e) => setDocType(e.target.value)} disabled={busy} aria-label="Type de document">{DOC_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      <button type="button" className="di-btn" data-extract disabled={busy || !docId || extracting} onClick={extract}>{extracting ? <Loader2 size={15} className="spin" /> : <Sparkles size={15} />}{extracting ? "Analyse en cours…" : "Extraire les informations"}</button></div>
    {docId && !extracting && <CoverageReport base={base} docId={docId} revision={revision} reading={readings[docId]} />}
    <LongReadings base={base} readings={readings} names={names} act={actReading} refresh={refreshReadings} onError={(e) => setError(errorText(e))} />
    <ReadyBar ready={readyAnswers} />
    {autoRun && <div data-analysis-progress-single>{autoRun.running && !isShown(readings[(autoRun.docs || []).find((d) => d.state === "running")?.id]) && <AnalysisProgress stage={autoRun.stage} filename={(autoRun.docs || []).find((d) => d.state === "running")?.filename || autoRun.filename} documentType={autoRun.documentType} pages={autoRun.pages} page={autoRun.page} found={autoRun.found} />}
        {autoRun.docs?.length > 1 || autoRun.docs?.some((d) => d.state === "error") ? <DocQueue docs={autoRun.docs} onRetry={autoRun.retry} running={autoRun.running} /> : null}
        {autoRun.running && <small className="di-muted">Les informations déjà disponibles restent consultables et validables pendant l’analyse. Vous pouvez aussi passer à la Faisabilité, au CCTP, à la DPGF ou au Planning.</small>}</div>}
    {rereading && <p className="di-report" role="status" data-rereading><Loader2 size={17} className="spin" /> Calepin relit vos documents déjà analysés pour retrouver tous les ouvrages. Quelques secondes…</p>}
    {error && <div className="di-report is-error" role="alert">{error}</div>}
    {report && <div className="di-report" role="status" data-report><Check size={17} /><div><b>{report.title}</b>{report.lines?.length > 0 && <ul>{report.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>}
      {report.changes?.length > 0 && <ChangesList state={{ loading: false, data: { changes: report.changes } }} limit={4} applied />}
      {report.open && <button type="button" className="di-btn is-primary" data-report-open onClick={() => openTarget({ module: "question", ...report.open })}>Ouvrir l’ouvrage dans le questionnaire</button>}</div></div>}

    {data && total.all + facts.length + existingWorks.length > 0 && <div className="di-bar">
      <div className="wo-mode" role="group" aria-label="Classer les résultats">{MODES.map(([id, label, Icon]) => <button key={id} type="button" aria-pressed={mode === id} data-mode={id} onClick={() => setMode(id)}><Icon size={16} aria-hidden="true" />{label}</button>)}</div>
      {mode === "work" ? <p className="wo-facts" data-work-summary><em className="di-chip is-inferred" data-identified>{plural(identified, "ouvrage identifié", "ouvrages identifiés")}</em><em className="di-chip is-check" data-waiting-total>{plural(waitingTotal, "information à traiter", "informations à traiter")}</em><em className="di-chip is-applied">{plural(total.done, "information traitée", "informations traitées")}</em></p> : <><div className="di-views" role="group" aria-label="Affichage">{VIEWS.map(([id, label]) => <button key={id} type="button" aria-pressed={view === id} data-view={id} onClick={() => setView(id)}>{label} <span data-view-count>{total[id]}</span></button>)}</div>
      <div className="di-summary" role="group" aria-label="Synthèse" data-summary>{counters.map(([id, label, tone]) => <button key={id} type="button" className={`is-${tone}`} data-summary-count={id} disabled={!size[id]} onClick={() => goTo(id)}><b>{size[id]}</b> <span>{label}</span></button>)}</div></>}
      <div className="di-filters" data-filters>
        <label className="di-find"><Search size={15} aria-hidden="true" /><input type="search" value={query} data-ingestion-search placeholder="Rechercher une information ou un ouvrage…" aria-label="Rechercher une information ou un ouvrage" onChange={(e) => setQuery(e.target.value)} /></label>
        {[...main, ...(moreFilters || otherCount ? others : [])].map(([key, all, list]) => <select key={key} value={filter[key]} data-filter={key} aria-label={all} onChange={(e) => setFilter({ ...filter, [key]: e.target.value })}><option value="">{all}</option>{list.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>)}
        {others.length > 0 && !otherCount && <button type="button" className="di-btn" data-filter-more aria-expanded={moreFilters} onClick={() => setMoreFilters(!moreFilters)}>Autres filtres</button>}
        {filtered && <button type="button" className="link-button" data-filter-clear onClick={() => { setFilter(NO_FILTER); setQuery(""); }}>Effacer les filtres</button>}
        <CategoryTools onAll={() => setAllCats(true)} onNone={() => setAllCats(false)} /></div></div>}
    {mode === "status" && data && facts.length > 0 && !total[view] && <p className="di-nothing" data-view-empty>{filtered ? "Aucun résultat avec cette recherche ou ces filtres." : view === "todo" ? "Tout est traité. Vous retrouvez vos décisions dans « Traité »." : "Rien ici pour le moment."}</p>}

    {mode === "work" && projectShown && <CategorySection {...section("project", projectOpen)} title="Informations générales du projet" tone={general.conflicts.length ? "error" : "info"} summary={<small>{projectOpen ? plural(projectOpen, "information à vérifier", "informations à vérifier") : "Tout est vérifié"}</small>} data-project-group>
      {eligible.length > 1 && general.todo.length > 0 && chosen.length > 0 && <div className="di-bulk is-active"><button type="button" className="di-btn is-primary" data-validate-selection disabled={busy} onClick={validateSelection}><Check size={15} />Valider la sélection ({chosen.length})</button></div>}
      {projectPart && <><ReadyLines part={projectPart} ready={readyAnswers} questions={proposals?.questions} openSource={openSource} />{applyPart(projectPart)}</>}{cards(general)}</CategorySection>}
    {mode === "status" && <>{conflicts.length > 0 && <CategorySection {...section("conflicts", size.conflicts)} title="Conflits à résoudre" tone="error" data-conflict-group><ul className="di-list">{conflicts.map((g) => <ConflictCard key={g.key} group={g} ctx={ctx} hidden={!groupMatches(g)} />)}</ul></CategorySection>}
    {failed.length > 0 && <CategorySection {...section("failed", size.failed)} title="Échecs d’application" tone="error" data-failed-group><ul className="di-done-list">{failed.map((f) => <DoneCard key={f.fact_id} fact={f} ctx={ctx} hidden={!matches(f)} />)}</ul></CategorySection>}
    {todo.length > 0 && <CategorySection {...section("todo", size.todo)} title="Informations à vérifier" tone="warn" data-todo-group>
      {eligible.length > 1 && <div className={`di-bulk${chosen.length ? " is-active" : ""}`} data-bulk>
        <label><input type="checkbox" data-select-all checked={chosen.length === eligible.length} onChange={() => setSelection(chosen.length === eligible.length ? [] : eligible.map((f) => f.fact_id))} /> Tout sélectionner ({eligible.length})</label>
        {chosen.length > 0 && <><button type="button" className="di-btn is-primary" data-validate-selection disabled={busy} onClick={validateSelection}><Check size={15} />Valider la sélection ({chosen.length})</button><small>Les informations incertaines ou en conflit ne sont jamais incluses.</small></>}</div>}
      <ul className="di-list">{todo.map((f) => <FactCard key={f.fact_id} fact={f} ctx={ctx} hidden={!matches(f)} selectable={eligible.length > 1 && eligible.includes(f)} selected={chosen.includes(f.fact_id)} onSelect={() => toggle(f.fact_id)} />)}</ul></CategorySection>}
    {answerParts.length > 0 && <CategorySection {...section("answers", size.answers)} title="Réponses trouvées pour vos ouvrages existants" tone="info" data-answers-group>{answerParts.map((p) => <Fold key={p.workId} id={`ready-${p.workId}`} title={p.label} count={plural(readyAnswers.rowsOf(p).length, "réponse", "réponses")}><ReadyLines part={p} ready={readyAnswers} questions={proposals?.questions} openSource={openSource} />{applyPart(p)}</Fold>)}</CategorySection>}</>}
    <WorkCandidates linkedTo={articles} isLinked={isLinked} onTarget={(id, to) => setTargets((t) => (t[id] === to ? t : { ...t, [id]: to }))} mode={mode} existing={data ? existingWorks : []} ready={readyAnswers} cardsOf={(id) => cards(linked(id))} countOf={(id) => openOf(linked(id))} conflictsOf={(p) => { const list = conflictsOf(p); return list.length > 0 && { count: list.length, node: <ul className="di-list">{list.map((g) => <ConflictCard key={g.key} group={g} ctx={ctx} />)}</ul> }; }} between={prescriptions} openSource={openSource} error={error} store={drafts} section={section} shows={showsWork} extraCount={unattached.filter(matches).length} extra={unattached.length > 0 && <ul className="di-done-list">{unattached.map((f) => <DoneCard key={f.fact_id} fact={f} ctx={ctx} hidden={!matches(f)} />)}</ul>} agencyMatches={agencyMatches} proposals={proposals} promoted={promoted} onPromote={(id) => setPromoted((p) => [...p, id])} merged={merged} setMerged={setMerged} {...ctx} />
    {mode === "status" && <>{done.length > 0 && <CategorySection {...section("done", size.done)} title="Informations validées" tone="ok" data-done-group><Balance counts={counts} /><ul className="di-done-list">{done.map((f) => <DoneCard key={f.fact_id} fact={f} ctx={ctx} hidden={!matches(f)} />)}</ul></CategorySection>}
    {pick("general").length > 0 && <CategorySection {...section("general", size.general)} title="Prescriptions générales et conditionnelles" hint="Ces passages fixent des règles pour l’ensemble du lot ou pour un cas éventuel. Ils ne créent aucun ouvrage ; vous pouvez les rattacher à un ouvrage si besoin." data-general-group><ul className="di-list">{pick("general").map((f) => <FactCard key={f.fact_id} fact={f} ctx={ctx} hidden={!matches(f)} />)}</ul></CategorySection>}
    {pick("reference").length > 0 && <CategorySection {...section("reference", size.reference)} title="Informations sans champ dans Calepin" hint="Calepin les a lues, mais aucun champ ne les reçoit : les valider ne modifie rien." data-reference-group><ul className="di-list">{pick("reference").map((f) => <FactCard key={f.fact_id} fact={f} ctx={ctx} hidden={!matches(f)} />)}</ul></CategorySection>}
    {pick("closed").length > 0 && <CategorySection {...section("closed", size.closed)} title="Informations rejetées ou remplacées" data-closed-group><ul className="di-rows">{pick("closed").map((f) => <DoneRow key={f.fact_id} fact={f} ctx={ctx} hidden={!matches(f)} />)}</ul></CategorySection>}
    {prescriptions}</>}
    {data && !facts.length && !extracting && <p className="di-muted" data-facts-empty>Aucune information extraite pour le moment. Choisissez un document puis lancez l’extraction.</p>}
    <CategorySection id="auto" count={auto.total} open={Boolean(cats.auto)} onToggle={() => setCats((c) => ({ ...c, auto: !c.auto }))} title="Réponses trouvées par l’analyse automatique" tone="ref" data-auto-review>
      {auto.count > 0 && <button type="button" className="di-btn" data-ef-confirm-all data-dr-validate-high disabled={busy} onClick={() => run(() => new Promise((resolve) => { window.dispatchEvent(new CustomEvent("calepin:confirm-high-candidates", { detail: { done: resolve } })); setTimeout(resolve, 15000); }))}>Confirmer les {plural(auto.count, "information", "informations")} à confiance élevée</button>}
      <DocumentReview embedded onProgress={setAutoRun} project={project} documents={documents} onOpenCctpQuestionnaire={onOpenCctpQuestionnaire} /></CategorySection>
    {passage && <SourceViewer cctpId={project.id} source={passage} info={passage.info} onClose={() => setPassage(null)} />}
    {viewed && src && <SourceViewer cctpId={project.id} source={{ attachmentId: src.document_id, page: src.page || null, quote: src.excerpt || "", filename: names[String(src.document_id)] }} position={at >= 0 ? `Information ${at + 1} sur ${reviewable.length}` : ""}
      onClose={() => { const { id, from, opener, top } = viewing; setViewing(null); setTimeout(() => {   // retour exactement là où on était ; après « Suivant », sur la fiche consultée
        if (id === from && opener?.isConnected) { opener.focus({ preventScroll: true }); return window.scrollBy({ top: opener.getBoundingClientRect().top - top, behavior: "instant" }); }   // le contenu au-dessus a pu grandir pendant la lecture
        const node = root.current?.querySelector(`[data-fact="${id}"], [data-work-facts~="${id}"]`), cat = node?.closest("[data-category]")?.dataset.category;
        if (cat && !cats[cat]) setCats((c) => ({ ...c, [cat]: true }));
        return setTimeout(() => node?.scrollIntoView({ block: "center" }), 30);
      }, 30); }}
      onPrev={at > 0 ? () => setViewing({ ...viewing, id: reviewable[at - 1].fact_id }) : null} onNext={at >= 0 && at < reviewable.length - 1 ? () => setViewing({ ...viewing, id: reviewable[at + 1].fact_id }) : null}
      info={{ label: viewed.label, value: viewed.value_label, reading: READING[viewed.review.reliability.code], reason: viewed.review.reliability.code === "USER" ? null : viewed.review.reliability.reason, article: String(viewed.context?.article || "").split("§")[0] || null, destination: destinationOf(viewed), link: fieldLink(viewed.review.fields[0]) }}
      actions={viewedPending && <SourceDecision key={viewed.fact_id} fact={viewed} busy={ctx.busy} onValidate={() => closeSource(() => validate(viewed))} onCorrect={(value) => closeSource(() => decide(viewed, "CORRECT", value))} />} />}
  </section>;
}

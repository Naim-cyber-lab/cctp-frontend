import { Changes, count as countText } from "./Differences";
import { fieldChanges } from "./FeasibilityImpactPanel";
import { openDeliverable, openTarget } from "../utils/openDeliverable";
import { ArrowUpRight, Check, ChevronDown, FileText, Loader2, Pencil, Sparkles, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { apiFetch, getWorkSuggestions } from "../api/client";
import { SourceViewer } from "./SourceViewer";
import { DocumentReview } from "./DocumentReview";
import { AnalysisProgress } from "./AnalysisProgress";
import { isReading, isShown, LongReadings, useReadings } from "./LongReading";
import { ChangesList, Utility, useChanges } from "./DocumentChanges";
import { SourceRef, isUnknownWork } from "./SourceRef";
import { Fold, TargetPicker, incoherent } from "./ReviewParts";
import { WorkCandidates } from "./WorkCandidates";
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

const GENERAL_KINDS = { GENERAL: "Prescription générale", CONDITIONAL: "Prescription conditionnelle", ADMIN: "Clause administrative", CHAPTER: "Titre de chapitre" };   // 1046 : ne décrit aucun ouvrage précis

const rereads = new Map();   // une seule relecture à la fois par projet, même si l'écran se charge deux fois
const reread = (base) => { if (!rereads.has(base)) rereads.set(base, apiFetch(`${base}/restructure`, { method: "POST", body: "{}" }).finally(() => rereads.delete(base))); return rereads.get(base); };

const pageOf = (source) => (source?.page ? `page ${source.page}` : null);
const changeCount = (state) => (state.loading ? "calcul…" : state.data?.changes?.length ? plural(state.data.changes.length, "modification", "modifications") : "aucune");

function FactCard({ fact, ctx, selectable, selected, onSelect }) {
  const { base, busy, names, revision } = ctx;
  const r = fact.review;
  const [editing, setEditing] = useState(false);
  const [targets, setTargets] = useState([]), [picking, setPicking] = useState(false);
  const loose = r.isWork;
  const [ref, state] = useChanges({ url: `${base}/${fact.fact_id}/changes` }, `${fact.fact_id}-${revision}`);
  const source = fact.sources?.find((s) => s.document_id);
  return <li ref={ref} className="di-card" data-fact={fact.fact_id} data-fact-concept={fact.concept_id} data-decision={r.decision.code} data-reliability={r.reliability.code}>
    <div className="di-head">
      {selectable && <input type="checkbox" checked={selected} aria-label={`Sélectionner ${fact.label}`} data-fact-select onChange={onSelect} />}
      <div><span className="di-label">{fact.label}{loose ? ` · ${isUnknownWork(fact.scope?.id) ? "Rattachement à préciser" : fact.scope.id}` : ""}{GENERAL_KINDS[fact.context?.kind] && <em className="di-chip" data-fact-role>{GENERAL_KINDS[fact.context.kind]}</em>}</span><p className="di-value" data-fact-value>{fact.value_label}</p></div>
      <div className="di-side"><em className={`di-chip is-${r.reliability.code.toLowerCase()}`} data-fact-reliability>{r.reliability.label}</em></div></div>
    {r.reliability.reason && r.reliability.code !== "USER" && <p className="di-warn">{r.reliability.reason}</p>}
    {r.blocked ? <p className="di-muted" data-fact-blocked>{r.blocked}</p> : <>
      <div className="di-block">{r.fields.map((f, i) => <Field key={i} field={f} />)}</div></>}
    {state.data?.utility?.why && <p className="di-muted" data-fact-why>{state.data.utility.why}</p>}
    {picking && <TargetPicker base={base} factIds={[fact.fact_id]} value={targets} onChange={setTargets} revision={revision} />}
    <div><Fold id="impacts" title="Utilité et conséquences métier" count={loose || r.blocked ? null : changeCount(state)}><Utility utility={state.data?.utility} />{(state.loading || state.error || state.data?.changes?.length > 0 || (!loose && !r.blocked)) && <ChangesList state={state} limit={3} />}</Fold>
      {source && <Fold id="source" title="Source documentaire" count={pageOf(source)}><SourceRef source={source} names={names} article={fact.context?.article} onOpen={() => ctx.onSource(fact.fact_id)} data-view-source={fact.fact_id} /></Fold>}</div>
    {editing ? <Editor fact={fact} busy={busy} onCancel={() => setEditing(false)} onSave={async (value) => { if (await ctx.decide(fact, "CORRECT", value)) setEditing(false); }} />
      : <div className="di-actions">
        {loose ? (picking ? <button type="button" className="di-btn is-primary" disabled={busy || !targets.length} data-attach-confirm onClick={() => ctx.act({ url: "/work-proposals/attach-to", body: { fact_ids: [fact.fact_id], lot_id: targets[0].lotId, work_id: targets[0].workId, decisions: { [fact.fact_id]: { status: "CONFIRM" } }, accept_incoherence: incoherent(targets[0]) }, kind: "attach" })}><Check size={15} />Rattacher à cet ouvrage</button>
          : <button type="button" className="di-btn is-primary" disabled={busy} data-attach-open onClick={() => setPicking(true)}>Choisir l’ouvrage concerné</button>)
          : <button type="button" className="di-btn is-primary" disabled={busy} data-fact-validate onClick={() => ctx.validate(fact, state.data?.changes || [])}><Check size={15} />{r.blocked ? "Garder comme référence" : "Valider"}</button>}
        <button type="button" className="di-btn" disabled={busy} data-fact-edit onClick={() => setEditing(true)}><Pencil size={14} />Corriger</button>
        <button type="button" className="di-btn is-quiet" disabled={busy} data-fact-reject onClick={() => ctx.reject(fact)}><X size={14} />Rejeter</button></div>}
  </li>;
}

const originText = (origin, names) => !origin ? "" : origin.kind === "DOCUMENT" || origin.documentId ? `${names[String(origin.documentId)] || "Document"}${origin.page ? ` · page ${origin.page}` : ""}` : origin.kind === "USER" ? "Saisie par vous" : "Déjà enregistrée dans le projet";

function ConflictOption({ fact, ctx, only }) {
  const [editing, setEditing] = useState(false);
  const [ref, state] = useChanges({ url: `${ctx.base}/${fact.fact_id}/changes` }, `${fact.fact_id}-${ctx.revision}`);
  const source = fact.sources?.find((s) => s.document_id);
  return <div ref={ref} className="di-option" data-conflict-option={fact.fact_id} data-fact={fact.fact_id}>
    <small>{only ? "Valeur proposée" : "Valeur lue dans un document"}</small><p className="di-value" data-conflict-proposed>{fact.value_label}</p>
    <div><Fold id="impacts" title="Utilité et conséquences si vous la retenez" count={changeCount(state)}><Utility utility={state.data?.utility} /><ChangesList state={state} limit={3} /></Fold>
      {source && <Fold id="source" title="Source documentaire" count={pageOf(source)}><SourceRef source={source} names={ctx.names} article={fact.context?.article} onOpen={() => ctx.onSource(fact.fact_id)} data-view-source={fact.fact_id} /></Fold>}</div>
    {editing ? <Editor fact={fact} busy={ctx.busy} onCancel={() => setEditing(false)} onSave={(value) => ctx.decide(fact, "CORRECT", value)} />
      : <div className="di-actions"><button type="button" className="di-btn is-primary" data-conflict-adopt disabled={ctx.busy} onClick={() => ctx.decide(fact, "ADOPT")}><Check size={15} />{only ? "Adopter la nouvelle valeur" : "Retenir cette valeur"}</button>
        <button type="button" className="di-btn" data-conflict-correct disabled={ctx.busy} onClick={() => setEditing(true)}><Pencil size={14} />Corriger</button></div>}
  </div>;
}

function ConflictCard({ group, ctx }) {
  const first = group.facts[0], field = first.review.fields[0], conflict = group.facts.map((f) => f.review.conflict).find(Boolean);
  const current = conflict?.current || field?.current;
  return <li className="di-card is-conflict" data-conflict={group.key}>
    <div className="di-head"><div><span className="di-label">{[field?.module, field?.work].filter(Boolean).join(" › ")}</span><h4>{field?.label || first.label}</h4></div><em className="di-chip is-check">Conflit à résoudre</em></div>
    <div className="di-options">
      {current && <div className="di-option is-current" data-conflict-current><small>Valeur actuelle</small><p className="di-value">{current}</p><span className="di-muted" data-conflict-origin>{originText(conflict?.currentOrigin || { kind: "PROJECT" }, ctx.names)}</span>
        <div className="di-actions"><button type="button" className="di-btn" data-conflict-keep disabled={ctx.busy} onClick={() => ctx.keep(group.facts)}>Conserver la valeur actuelle</button></div></div>}
      {group.facts.map((f) => <ConflictOption key={f.fact_id} fact={f} ctx={ctx} only={group.facts.length === 1} />)}</div>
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

const NEEDS_ACTION = new Set(["INCOMPLETE", "FAILED", "CHANGED"]);
const STATUS_TONE = { APPLIED: "ok", NO_CHANGE: "ok", KEPT: "ref", INCOMPLETE: "todo", FAILED: "error", CHANGED: "todo" };

/** 1055 : carte compacte d'une information validée — la valeur d'abord, la destination en second, les conséquences repliées. */
function DoneCard({ fact, ctx }) {
  const r = fact.review, source = fact.sources?.find((s) => s.document_id), field = r.fields[0];
  const [targets, setTargets] = useState([]), [picking, setPicking] = useState(false), [creating, setCreating] = useState(null);   // 1067 : créer l'ouvrage depuis l'information
  const code = r.application.code, attachable = code === "INCOMPLETE" && !r.blocked;
  const where = field ? [field.module, field.work || field.lot].filter(Boolean).join(" · ") : r.module;
  const link = field && (field.workId ? openDeliverable("question", { lotId: field.lotId, workId: field.workId, questionId: field.questionId }) : field.feasibilityKey ? openDeliverable("field", { fieldKey: field.feasibilityKey }) : null);
  const attach = async () => {   // une prescription générale peut être rattachée à plusieurs ouvrages compatibles à la fois
    for (const t of targets) {
      if (!(await ctx.act({ url: "/work-proposals/attach-to", body: { fact_ids: [fact.fact_id], lot_id: t.lotId, work_id: t.workId, decisions: { [fact.fact_id]: { status: "CONFIRM" } }, accept_incoherence: incoherent(t) }, kind: "attach" }))) return;
    }
    setPicking(false); setTargets([]);
  };
  return <li className={`di-done is-${STATUS_TONE[code] || "todo"}`} data-fact={fact.fact_id} data-fact-concept={fact.concept_id} data-application={code}>
    <div className="di-done-head"><span className="di-done-where" data-fact-destination>{where}</span><em className={`di-chip is-${code.toLowerCase()}`} data-fact-application>{r.application.label}</em></div>
    <b className="di-done-label">{field?.label || fact.label}</b>
    <p className="di-done-value" data-fact-value>{fact.value_label}</p>
    {code === "FAILED" && <p className="di-warn" role="alert" data-fact-failed>L’enregistrement a échoué. Rechargez la page ; si le problème persiste, corrigez la valeur ou rattachez-la à nouveau.</p>}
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
      {source && <button type="button" className="di-btn is-small" data-view-source={fact.fact_id} title={ctx.names[String(source.document_id)] || "Document"} onClick={() => ctx.onSource(fact.fact_id)}><FileText size={14} aria-hidden="true" />Voir la source{source.page ? ` · page ${source.page}` : ""}</button>}
      {link && code !== "INCOMPLETE" && <button type="button" className="di-btn is-small" data-field-link onClick={link.go}><ArrowUpRight size={14} aria-hidden="true" />Voir le champ</button>}
      {code === "APPLIED" && field && <Consequences field={field} ctx={ctx} />}</div>
  </li>;
}

function DoneRow({ fact, ctx }) {
  const r = fact.review, source = fact.sources?.find((s) => s.document_id), rejected = r.decision.code === "REJECTED";
  return <li className="di-row" data-fact={fact.fact_id} data-fact-concept={fact.concept_id} data-application={r.application.code}>
    <div><b>{fact.label}</b> <span data-fact-value>{fact.value_label}</span>{!rejected && r.fields[0]?.work ? <small> · {r.fields[0].work}</small> : null}</div>
    <em className={`di-chip is-${r.application.code.toLowerCase()}`} data-fact-application>{rejected ? r.decision.label : r.application.label}</em>
    {!rejected && r.fields[0] && <Field field={r.fields[0]} applied />}
    {r.application.code === "APPLIED" && r.fields[0] && <Consequences field={r.fields[0]} ctx={ctx} />}
    {!rejected && r.application.code === "INCOMPLETE" && <span className="di-muted">{r.blocked || "Choisissez l’ouvrage concerné pour l’appliquer."}</span>}
    {source && <SourceRef compact source={source} names={ctx.names} article={fact.context?.article} onOpen={() => ctx.onSource(fact.fact_id)} data-view-source={fact.fact_id} />}
  </li>;
}

function DoneSection({ done, total, counts, ctx }) {
  const [tab, setTab] = useState("all"), [query, setQuery] = useState("");
  const applied = done.filter((f) => !NEEDS_ACTION.has(f.review.application.code)), todo = done.filter((f) => NEEDS_ACTION.has(f.review.application.code));
  const needle = query.trim().toLowerCase();
  const list = (tab === "applied" ? applied : tab === "todo" ? todo : done).filter((f) => !needle || [f.label, f.value_label, f.review.fields[0]?.label, f.review.fields[0]?.work].filter(Boolean).join(" ").toLowerCase().includes(needle));
  const tiles = [[counts.feasibilityFields || 0, "Champs du projet renseignés"], [counts.cctpAnswers || 0, "Réponses préremplies"], [counts.worksCreated || 0, "Ouvrages créés"], [Math.max(0, (counts.worksFilled || 0) - (counts.worksCreated || 0)), "Ouvrages complétés"]];
  return <section className="di-group" data-done-group><h3>Informations validées <span className="di-count">{total}</span></h3>
    <div className="di-tiles" data-balance>{tiles.map(([n, label]) => <div key={label} className="di-tile"><b>{n}</b><span>{label}</span></div>)}</div>
    <div className="di-done-bar"><div className="di-tabs" role="tablist">{[["all", "Toutes", done.length], ["applied", "Appliquées", applied.length], ["todo", "À rattacher", todo.length]].map(([id, label, n]) =>
      <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "is-on" : ""} data-done-tab={id} onClick={() => setTab(id)}>{label} <span>{n}</span></button>)}</div>
      <input type="search" className="di-search" placeholder="Rechercher une information…" value={query} onChange={(e) => setQuery(e.target.value)} data-done-search aria-label="Rechercher une information" /></div>
    {list.length ? <ul className="di-done-list">{list.map((f) => <DoneCard key={f.fact_id} fact={f} ctx={ctx} />)}</ul> : <p className="di-muted">Aucune information dans cette vue.</p>}
  </section>;
}

/** 1061 (phase D) : rapport de couverture du document choisi, calculé sans IA. Replié par défaut. */
function CoverageReport({ base, docId, revision }) {
  const [open, setOpen] = useState(false), [data, setData] = useState(null);
  useEffect(() => { if (!open) return undefined; let live = true; setData(null); apiFetch(`${base}/coverage/${docId}`).then((d) => live && setData(d)).catch((e) => live && setData({ error: e?.detail || e?.message || "Rapport indisponible" })); return () => { live = false; }; }, [open, base, docId, revision]);
  return <details className="di-more" data-coverage-report open={open} onToggle={(e) => setOpen(e.currentTarget.open)}><summary>Rapport de couverture du document</summary>
    {!data ? <p className="di-muted">Calcul…</p> : data.error ? <p className="di-warn" role="alert">{String(data.error)}</p> : <div className="di-coverage">
      <ul>
        <li data-coverage-pages><b>{data.pages.read}/{data.pages.total}</b> pages lues{data.pages.unreadable.length > 0 && <> · <span className="di-warn-text">non exploitables : p. {data.pages.unreadable.join(", ")}</span></>}</li>
        <li data-coverage-articles><b>{data.articles.exploited}/{data.articles.worth}</b> articles exploités ({data.articles.total} repérés, dont {data.works} ouvrages)</li>{data.workLines?.total > 0 && <li data-coverage-lines><b>{data.workLines.total}</b> lignes dans les articles d’ouvrage : {data.workLines.answers} lues comme réponses, {data.workLines.prescriptions} gardées telles quelles, {data.workLines.location} de localisation{data.workLines.introductions ? `, ${data.workLines.introductions} d’introduction` : ""}</li>}
        <li data-coverage-facts><b>{data.facts.total}</b> informations extraites · {data.facts.withDestination} avec destination · <span data-coverage-unmapped>{data.facts.withoutDestination} sans destination (conservées)</span> · {data.facts.toCheck} à vérifier</li>
      </ul>
      {data.articles.notExploited.length > 0 && <details><summary>Articles sans information extraite ({data.articles.notExploited.length})</summary><ul className="di-coverage-list">{data.articles.notExploited.map((a, i) => <li key={i}><b>{a.number}</b> {a.title} <small className="di-muted">p. {a.page} · {a.reason}</small></li>)}</ul></details>}
      <small className="di-muted">{data.note}</small></div>}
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
  const [filter, setFilter] = useState({ status: "", module: "", lot: "", work: "" });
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
  const extracting = sending || isReading(readings[docId]);
  const extract = async () => {
    setSending(true); setError(""); setReport(null);
    try { await actReading("", { attachment_id: docId, document_type: docType, domains: ["PROJECT", "BUILDING", "OUVRAGE", "PERFORMANCE"] }); }
    catch (e) { setError(errorText(e)); } finally { setSending(false); }
  };
  const validate = (fact, changes = []) => run(() => send(`/${fact.fact_id}/validate`), (r) => ({ title: r.applied_now > 0 ? `${fact.label} enregistrée dans le projet.` : `${fact.label} validée, sans modification du projet.`, lines: [], changes: r.applied_now > 0 ? changes : [] }));
  const decide = (fact, decision, value = null) => run(() => send(`/${fact.fact_id}/arbitrate`, { decision, value }), (r) => ({ title: r.applied_now > 0 ? `${fact.label} : votre choix est enregistré dans le projet.` : `${fact.label} : votre choix est noté, le projet n’est pas modifié.`, lines: [] }));
  const keep = (facts) => run(async () => { for (const f of facts) await send(`/${f.fact_id}/arbitrate`, { decision: "KEEP" }); }, () => ({ title: "Valeur actuelle conservée, rien n’a été modifié.", lines: [] }));
  const reject = (fact) => run(() => send(`/${fact.fact_id}/reject`, { reason: "NOT_RELEVANT" }), () => ({ title: `${fact.label} rejetée, rien n’a été modifié.`, lines: [] }));
  const act = ({ url, body, kind, label }, changes = 0, preview = null) => run(() => send(url, body), (r) => kind === "createMany" ? { title: `${plural(r.created.length, "ouvrage créé", "ouvrages créés")} dans le questionnaire.`, lines: [...r.created.map((w) => w.label), ...r.skipped.map((w) => `Non créé : ${w.name} — ${w.reason}`)], open: r.created[0] ? { lotId: r.created[0].lotId, workId: r.created[0].workId, questionId: r.created[0].firstMissing?.id || "Q-W01" } : null }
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
  const [autoOpen, setAutoOpen] = useState(false);   // ouvert d'office tant que c'est la seule matière à vérifier ; ne se referme jamais tout seul
  useEffect(() => { if (data && !facts.length && auto.total > 0) setAutoOpen(true); }, [data, facts.length, auto.total]);
  const inProposal = useMemo(() => new Set((proposals?.proposals || []).flatMap((p) => p.factIds)), [proposals]);
  const matches = (f) => { const x = f.review.fields[0] || {}; return (!filter.module || f.review.module === filter.module) && (!filter.lot || x.lot === filter.lot) && (!filter.work || x.work === filter.work); };
  const pending = facts.filter((f) => ["TO_VALIDATE", "CONFLICT"].includes(f.review.decision.code) && !inProposal.has(f.fact_id));
  const general = pending.filter((f) => GENERAL_KINDS[f.context?.kind]);   // 1046 : généralités et clauses conditionnelles, jamais mêlées aux ouvrages ni aux conflits
  const open = pending.filter((f) => !general.includes(f));
  const reference = open.filter((f) => f.review.blocked);
  const conflictFacts = open.filter((f) => f.review.decision.code === "CONFLICT" && !f.review.blocked);
  const conflicts = Object.values(conflictFacts.reduce((acc, f) => { const x = f.review.fields[0] || {}; const key = `${x.workId || x.work || ""}|${x.label || f.concept_id}`; (acc[key] ||= { key, facts: [] }).facts.push(f); return acc; }, {}));   // un seul conflit par champ, même s'il alimente plusieurs modules
  const todo = open.filter((f) => f.review.decision.code === "TO_VALIDATE" && !f.review.blocked);
  const done = facts.filter((f) => f.review.decision.code === "VALIDATED"), closed = facts.filter((f) => f.review.decision.code === "REJECTED");
  const allWorks = (proposals?.proposals || []).filter((p) => !merged[p.id]);
  const shownWorks = proposals && { ...proposals, proposals: proposals.proposals.filter((p) => (!filter.work || p.name === filter.work) && (!filter.lot || proposals.lotLabel === filter.lot || !proposals.lotLabel) && (!filter.module || filter.module === "CCTP")) };
  const eligible = todo.filter((f) => !f.review.isWork && !(f.review.blocked && ["ADMIN", "CHAPTER"].includes(f.context?.kind)) && f.review.reliability.code !== "CHECK" && matches(f));
  const chosen = selection.filter((id) => eligible.some((f) => f.fact_id === id));
  const validateSelection = () => run(async () => {
    const result = await send("/validate-selection", { fact_ids: chosen });
    setSelection([]);
    return result;
  }, (r, before, after) => ({ title: `${plural(r.validated.length, "information validée", "informations validées")}.`, lines: [`${Math.max(0, (after.feasibilityFields || 0) - (before.feasibilityFields || 0))} champ(s) du projet renseigné(s)`, `${Math.max(0, (after.cctpAnswers || 0) - (before.cctpAnswers || 0))} question(s) préremplie(s)`, r.skipped.length ? `${plural(r.skipped.length, "information laissée", "informations laissées")} de côté : à vérifier une par une` : ""].filter(Boolean) }));

  const options = (get) => [...new Set(facts.filter((f) => f.review.decision.code !== "REJECTED").map(get).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr"));
  const filters = [["module", "Module", options((f) => f.review.module)], ["lot", "Lot", options((f) => f.review.fields[0]?.lot)], ["work", "Ouvrage", options((f) => f.review.fields[0]?.work)]];
  const show = (status) => !filter.status || filter.status === status;
  const counters = [["todo", "à vérifier", todo.length], ["works", "ouvrages identifiés", allWorks.filter((p) => p.nature.code === "AUTONOMOUS" || promoted.includes(p.id)).length], ["conflicts", "conflits à résoudre", conflicts.length], ["done", "validées", done.length]];
  const counts = data?.ingestion?.counts || {};
  const reviewable = [...todo, ...conflictFacts, ...done].filter((f) => f.sources?.some((s) => s.document_id && (s.page || s.excerpt)));
  const ctx = { base, busy: busy || rereading, names, revision, works: proposals?.works || [], families: proposals?.families || [], onOpenWork, onNavigate, onSource: (id) => setViewing({ id, from: id, opener: document.activeElement, top: document.activeElement?.getBoundingClientRect().top }), validate, decide, keep, reject, act };
  const viewed = viewing && facts.find((f) => f.fact_id === viewing.id), src = viewed?.sources?.find((s) => s.document_id), at = viewed ? reviewable.findIndex((f) => f.fact_id === viewed.fact_id) : -1;
  const toggle = (id) => setSelection((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  return <section className="di" data-extracted-facts aria-label="Informations lues dans vos documents">
    <header className="di-top"><div><h2>Informations lues dans vos documents</h2><p>Vérifiez, validez : Calepin renseigne le projet. Rien n’est enregistré sans votre accord.</p></div>
      <div className="di-extract"><select value={docId} onChange={(e) => setDocId(e.target.value)} disabled={busy || !readable.length} aria-label="Document à analyser">{readable.length ? readable.map((d) => <option key={d.id} value={d.id}>{d.filename}</option>) : <option value="">Aucun document lisible</option>}</select>
        <select value={docType} onChange={(e) => setDocType(e.target.value)} disabled={busy} aria-label="Type de document">{DOC_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <button type="button" className="di-btn" data-extract disabled={busy || !docId || extracting} onClick={extract}>{extracting ? <Loader2 size={15} className="spin" /> : <Sparkles size={15} />}{extracting ? "Analyse en cours…" : "Extraire les informations"}</button></div></header>
    {docId && !extracting && <CoverageReport base={base} docId={docId} revision={revision} />}
    <LongReadings base={base} readings={readings} names={names} act={actReading} refresh={refreshReadings} onError={(e) => setError(errorText(e))} />
    {autoRun && <div data-analysis-progress-single>{autoRun.running && !isShown(readings[(autoRun.docs || []).find((d) => d.state === "running")?.id]) && <AnalysisProgress stage={autoRun.stage} filename={(autoRun.docs || []).find((d) => d.state === "running")?.filename || autoRun.filename} documentType={autoRun.documentType} pages={autoRun.pages} page={autoRun.page} found={autoRun.found} />}
        {autoRun.docs?.length > 1 || autoRun.docs?.some((d) => d.state === "error") ? <DocQueue docs={autoRun.docs} onRetry={autoRun.retry} running={autoRun.running} /> : null}
        {autoRun.running && <small className="di-muted">Les informations déjà disponibles restent consultables et validables pendant l’analyse. Vous pouvez aussi passer à la Faisabilité, au CCTP, à la DPGF ou au Planning.</small>}</div>}
    {rereading && <p className="di-report" role="status" data-rereading><Loader2 size={17} className="spin" /> Calepin relit vos documents déjà analysés pour retrouver tous les ouvrages. Quelques secondes…</p>}
    {error && <div className="di-report is-error" role="alert">{error}</div>}
    {report && <div className="di-report" role="status" data-report><Check size={17} /><div><b>{report.title}</b>{report.lines?.length > 0 && <ul>{report.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>}
      {report.changes?.length > 0 && <ChangesList state={{ loading: false, data: { changes: report.changes } }} limit={4} applied />}
      {report.open && <button type="button" className="di-btn is-primary" data-report-open onClick={() => openTarget({ module: "question", ...report.open })}>Ouvrir l’ouvrage dans le questionnaire</button>}</div></div>}

    {data && facts.length > 0 && <>
      <div className="di-summary" role="group" aria-label="Synthèse" data-summary>{counters.map(([id, label, n]) => <button key={id} type="button" aria-pressed={filter.status === id} className={`is-${id}${filter.status === id ? " on" : ""}`} data-summary-count={id} disabled={id === "works" ? !allWorks.length : !n} onClick={() => setFilter({ ...filter, status: filter.status === id ? "" : id })}><b>{n}</b><span>{label}</span></button>)}</div>
      <div className="di-filters" data-filters>{filters.filter(([, , list]) => list.length > 1).map(([key, label, list]) => <label key={key}>{label}<select value={filter[key]} data-filter={key} onChange={(e) => setFilter({ ...filter, [key]: e.target.value })}><option value="">Tous</option>{list.map((o) => <option key={o}>{o}</option>)}</select></label>)}
        {Object.values(filter).some(Boolean) && <button type="button" className="link-button" data-filter-clear onClick={() => setFilter({ status: "", module: "", lot: "", work: "" })}>Tout afficher</button>}</div></>}

    {show("conflicts") && conflicts.filter((g) => matches(g.facts[0])).length > 0 && <section className="di-group" data-conflict-group><h3>Conflits à résoudre <span className="di-count">{conflicts.length}</span></h3><ul className="di-list">{conflicts.filter((g) => matches(g.facts[0])).map((g) => <ConflictCard key={g.key} group={g} ctx={ctx} />)}</ul></section>}
    {show("todo") && todo.filter(matches).length > 0 && <section className="di-group" data-todo-group><h3>Informations à vérifier <span className="di-count">{todo.length}</span></h3>
      {eligible.length + auto.count > 1 && <div className="di-bulk" data-bulk>
        {eligible.length > 0 && <><label><input type="checkbox" data-select-all checked={chosen.length === eligible.length} onChange={() => setSelection(chosen.length === eligible.length ? [] : eligible.map((f) => f.fact_id))} /> Tout sélectionner ({eligible.length})</label>
        <button type="button" className="di-btn is-primary" data-validate-selection disabled={busy || !chosen.length} onClick={validateSelection}><Check size={15} />Valider la sélection{chosen.length ? ` (${chosen.length})` : ""}</button><small>Les informations incertaines ou en conflit ne sont jamais incluses.</small></>}</div>}
      <ul className="di-list">{todo.filter(matches).map((f) => <FactCard key={f.fact_id} fact={f} ctx={ctx} selectable={eligible.includes(f)} selected={chosen.includes(f.fact_id)} onSelect={() => toggle(f.fact_id)} />)}</ul></section>}
    {show("works") && shownWorks && <WorkCandidates agencyMatches={agencyMatches} proposals={shownWorks} promoted={promoted} onPromote={(id) => setPromoted((p) => [...p, id])} merged={merged} setMerged={setMerged} {...ctx} />}
    {show("done") && done.length > 0 && <DoneSection done={done.filter(matches)} total={done.length} counts={counts} ctx={ctx} />}
    {!filter.status && general.length > 0 && <details className="di-more" data-general-group><summary>Prescriptions générales et conditionnelles ({general.length})</summary><p className="di-muted">Ces passages fixent des règles pour l’ensemble du lot ou pour un cas éventuel. Ils ne créent aucun ouvrage ; vous pouvez les rattacher à un ouvrage si besoin.</p><ul className="di-list">{general.map((f) => <FactCard key={f.fact_id} fact={f} ctx={ctx} />)}</ul></details>}
    {!filter.status && reference.length > 0 && <details className="di-more" data-reference-group><summary>Informations sans champ dans Calepin ({reference.length})</summary><p className="di-muted">Calepin les a lues, mais aucun champ ne les reçoit : les valider ne modifie rien.</p><ul className="di-list">{reference.map((f) => <FactCard key={f.fact_id} fact={f} ctx={ctx} />)}</ul></details>}
    {!filter.status && closed.length > 0 && <details className="di-more" data-closed-group><summary>Informations rejetées ou remplacées ({closed.length})</summary><ul className="di-rows">{closed.map((f) => <DoneRow key={f.fact_id} fact={f} ctx={ctx} />)}</ul></details>}
    {data && !facts.length && !extracting && <p className="di-muted" data-facts-empty>Aucune information extraite pour le moment. Choisissez un document puis lancez l’extraction.</p>}
    <details className="di-more" data-auto-review open={autoOpen} onToggle={(e) => setAutoOpen(e.currentTarget.open)}><summary>Réponses trouvées par l’analyse automatique{auto.total ? ` (${auto.total})` : ""}</summary>
      {auto.count > 0 && <button type="button" className="di-btn" data-ef-confirm-all data-dr-validate-high disabled={busy} onClick={() => run(() => new Promise((resolve) => { window.dispatchEvent(new CustomEvent("calepin:confirm-high-candidates", { detail: { done: resolve } })); setTimeout(resolve, 15000); }))}>Confirmer les {plural(auto.count, "information", "informations")} à confiance élevée</button>}
      <DocumentReview embedded onProgress={setAutoRun} project={project} documents={documents} onOpenCctpQuestionnaire={onOpenCctpQuestionnaire} /></details>
    {viewed && src && <SourceViewer cctpId={project.id} source={{ attachmentId: src.document_id, page: src.page || null, quote: src.excerpt || "", filename: names[String(src.document_id)] }} position={at >= 0 ? `Information ${at + 1} sur ${reviewable.length}` : ""}
      onClose={() => { const { id, from, opener, top } = viewing; setViewing(null); setTimeout(() => {   // retour exactement là où on était ; après « Suivant », sur la fiche consultée
        if (id === from && opener?.isConnected) { opener.focus({ preventScroll: true }); return window.scrollBy({ top: opener.getBoundingClientRect().top - top, behavior: "instant" }); }   // le contenu au-dessus a pu grandir pendant la lecture
        return document.querySelector(`[data-fact="${id}"], [data-work-facts~="${id}"]`)?.scrollIntoView({ block: "center" });
      }, 30); }}
      onPrev={at > 0 ? () => setViewing({ ...viewing, id: reviewable[at - 1].fact_id }) : null} onNext={at >= 0 && at < reviewable.length - 1 ? () => setViewing({ ...viewing, id: reviewable[at + 1].fact_id }) : null}>
      <div className="sv-fact" data-source-fact><h3>Information lue</h3><b>{viewed.label}</b><div className="sv-value">{viewed.value_label}</div><em className={`di-chip is-${viewed.review.reliability.code.toLowerCase()}`}>{viewed.review.reliability.label}</em></div>
      {src.excerpt && <div><h3>Passage du document</h3><blockquote className="sv-quote">{src.excerpt}</blockquote></div>}
    </SourceViewer>}
  </section>;
}

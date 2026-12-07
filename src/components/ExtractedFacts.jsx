import { useCallback, useEffect, useMemo, useState } from "react";
import { apiFetch } from "../api/client";
import "../extracted-facts.css";

// Faits extraits par l'IA (Claude) : relecture humaine. Principe : l'IA propose, jamais n'applique. Chaque fait montre son document, sa page et l'extrait ;
// rien n'est validé sans action de votre part ; un conflit ne choisit jamais de gagnant à votre place. Aucun code interne à l'écran.
const errorText = (error) => error?.detail?.message || (typeof error?.detail === "string" ? error.detail : "") || error?.message || "Une erreur est survenue";
const DOC_TYPES = [["CCTP", "CCTP"], ["NOTICE", "Notice"], ["DPGF", "DPGF / bordereau"], ["ESTIMATE", "Estimation"], ["QUOTE", "Devis"], ["TECHNICAL_SHEET", "Fiche technique"], ["REPORT", "Rapport / étude"], ["PROGRAM", "Programme"], ["OTHER", "Autre"]];
const REASONS = [["WRONG_VALUE", "Valeur erronée"], ["WRONG_SCOPE", "Ne concerne pas cet ouvrage"], ["WRONG_DOCUMENT", "Mauvais document"], ["OUTDATED_SOURCE", "Source dépassée"], ["NOT_RELEVANT", "Sans intérêt"], ["OTHER", "Autre"]];
const CONFIDENCE = { HIGH: "Confiance élevée", MEDIUM: "À vérifier", LOW: "Peu fiable" };
const READABLE = /\.(pdf|docx|txt|xlsx)$/i;

export function ExtractedFacts({ project, documents = [] }) {
  const base = `/cctps/${project.id}/facts`;
  const readable = useMemo(() => documents.filter((d) => !d.archived && READABLE.test(d.filename || "")), [documents]);
  const names = useMemo(() => Object.fromEntries(documents.map((d) => [String(d.id), d.filename])), [documents]);
  const [data, setData] = useState(null);
  const [docId, setDocId] = useState("");
  const [docType, setDocType] = useState("CCTP");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(null);     // { id, value, unit }
  const [rejecting, setRejecting] = useState(null); // { id, reason }
  const [showClosed, setShowClosed] = useState(false);

  const load = useCallback(async () => {
    try { setData(await apiFetch(base)); } catch (e) { setError(errorText(e)); }
  }, [base]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (!docId && readable.length) setDocId(String(readable[0].id)); }, [readable, docId]);

  const run = async (action, success) => {
    setBusy(true); setError(""); setMessage("");
    try { const result = await action(); await load(); if (success) setMessage(success(result)); } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  const extract = () => run(
    () => apiFetch(`${base}/ingest`, { method: "POST", body: JSON.stringify({ attachment_id: docId, document_type: docType, domains: ["PROJECT", "OUVRAGE", "PERFORMANCE"] }) }),
    (r) => `${r.created} nouveau${r.created > 1 ? "x" : ""} fait${r.created > 1 ? "s" : ""} à vérifier${r.unchanged ? ` · ${r.unchanged} déjà connu${r.unchanged > 1 ? "s" : ""}` : ""}${r.conflicts?.length ? ` · ${r.conflicts.length} contradiction${r.conflicts.length > 1 ? "s" : ""} à arbitrer` : ""}${r.document?.truncated ? " · document très long : la fin n'a pas été lue" : ""}${r.failed_batches?.length ? ` · ${r.failed_batches.length} partie(s) non lue(s)` : ""}.`);
  const post = (path, body, success) => run(() => apiFetch(`${base}${path}`, { method: "POST", body: JSON.stringify(body || {}) }), success ? () => success : null);
  const saveEdit = (fact) => {
    const value = fact.datatype === "QUANTITY" ? { type: "QUANTITY", data: Number(String(editing.value).replace(",", ".")), unit: editing.unit } : { type: fact.datatype, data: editing.value };
    return run(() => apiFetch(`${base}/${fact.fact_id}/modify`, { method: "POST", body: JSON.stringify({ value }) }), () => "Valeur corrigée et validée.").then(() => setEditing(null));
  };

  const facts = data?.facts || [];
  const proposed = facts.filter((f) => ["PROPOSED", "EXTRACTED"].includes(f.status) && f.knowledge_status === "KNOWN");
  const validated = facts.filter((f) => f.status === "VALIDATED");
  const closed = facts.filter((f) => ["REJECTED", "STALE", "SUPERSEDED"].includes(f.status));
  const source = (f) => { const s = f.sources?.[0] || {}; return { name: names[String(s.document_id)] || "Document", page: s.page, excerpt: s.excerpt, inferred: s.source_type === "AI_INFERENCE" }; };

  const card = (f, actions = true) => {
    const s = source(f);
    return <li key={f.fact_id} className="dr-card ef-card" data-fact={f.fact_id}>
      <div className="dr-head"><b>{f.label}</b>{f.status === "VALIDATED" ? <span className="ef-conf ef-HIGH">Validé</span> : f.status === "REJECTED" ? <span className="ef-conf ef-LOW">Rejeté</span> : ["STALE", "SUPERSEDED"].includes(f.status) ? <span className="ef-conf ef-MEDIUM">Obsolète</span> : <span className={`ef-conf ef-${f.confidence?.level}`}>{CONFIDENCE[f.confidence?.level] || "À vérifier"}</span>}{s.inferred && <span className="ef-conf ef-inferred">Déduit du document</span>}</div>
      <div className="dr-value">{f.value_label}{f.scope?.id && !["UNKNOWN", f.scope.type, f.value_label].includes(f.scope.id) ? <small className="ef-scope"> · {f.scope.id}</small> : f.scope?.id === "UNKNOWN" ? <small className="ef-scope"> · ouvrage à préciser</small> : null}</div>
      <ul className="dr-sources"><li><b>{s.name}</b>{s.page ? ` · page ${s.page}` : ""}{s.excerpt ? <q className="ef-excerpt">{s.excerpt}</q> : null}</li></ul>
      {actions && f.status !== "VALIDATED" && (editing?.id === f.fact_id ? <div className="ef-edit">
        {f.options ? <select value={editing.value} onChange={(e) => setEditing({ ...editing, value: e.target.value })} aria-label="Nouvelle valeur">{f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
          : <input value={editing.value} onChange={(e) => setEditing({ ...editing, value: e.target.value })} aria-label="Nouvelle valeur" />}
        {f.datatype === "QUANTITY" && <input className="ef-unit" value={editing.unit} onChange={(e) => setEditing({ ...editing, unit: e.target.value })} aria-label="Unité" />}
        <button type="button" className="primary" disabled={busy} onClick={() => saveEdit(f)}>Enregistrer</button><button type="button" className="secondary" onClick={() => setEditing(null)}>Annuler</button></div>
        : rejecting?.id === f.fact_id ? <div className="ef-edit"><select value={rejecting.reason} onChange={(e) => setRejecting({ ...rejecting, reason: e.target.value })} aria-label="Motif du rejet">{REASONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          <button type="button" className="primary" disabled={busy} onClick={() => post(`/${f.fact_id}/reject`, { reason: rejecting.reason }, "Fait rejeté.").then(() => setRejecting(null))}>Rejeter</button><button type="button" className="secondary" onClick={() => setRejecting(null)}>Annuler</button></div>
          : <div className="ef-actions"><button type="button" className="primary" disabled={busy} onClick={() => post(`/${f.fact_id}/validate`, {}, "Fait validé.")}>Valider</button>
            <button type="button" className="secondary" disabled={busy} onClick={() => setEditing({ id: f.fact_id, value: f.options ? (f.value?.data ?? f.options[0].value) : (f.value?.data ?? ""), unit: f.value?.unit || "" })}>Corriger</button>
            <button type="button" className="secondary" disabled={busy} onClick={() => setRejecting({ id: f.fact_id, reason: "WRONG_VALUE" })}>Rejeter</button></div>)}
    </li>;
  };

  return <section className="dr ef" data-extracted-facts aria-label="Faits extraits par l'IA">
    <div><span className="eyebrow">ANALYSE PAR L'IA</span><h2 className="dr-compact-title">Faits extraits de vos documents</h2>
      <p>L'IA lit le document et propose des informations avec leur source. Rien n'est appliqué au projet tant que vous ne l'avez pas validé.</p></div>
    <div className="ef-extract">
      <select value={docId} onChange={(e) => setDocId(e.target.value)} disabled={busy || !readable.length} aria-label="Document à analyser">{readable.length ? readable.map((d) => <option key={d.id} value={d.id}>{d.filename}</option>) : <option value="">Aucun document lisible (PDF, Word, Excel, texte)</option>}</select>
      <select value={docType} onChange={(e) => setDocType(e.target.value)} disabled={busy} aria-label="Type de document">{DOC_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      <button type="button" className="primary" disabled={busy || !docId} onClick={extract}>{busy ? "Analyse en cours…" : "Extraire les faits"}</button>
    </div>
    {error && <div className="project-documents-error" role="alert">{error}</div>}{message && <div className="documents-analysis-progress" role="status">{message}</div>}

    {data?.conflicts?.length > 0 && <div className="dr-group ef-conflicts"><h3>Valeurs contradictoires <span className="dr-count">{data.conflicts.length}</span></h3><p>Deux sources donnent des valeurs différentes : choisissez celle à retenir.</p>
      <ul className="dr-list">{data.conflicts.map((c) => <li key={c.conflict_id} className="dr-card ef-card" data-conflict={c.conflict_id}><div className="dr-head"><b>{c.label}</b><span className="ef-conf ef-LOW">Contradiction</span></div>
        <div className="ef-actions">{c.candidates.map((cand) => <button type="button" key={cand.fact_id} className="secondary" disabled={busy} onClick={() => post(`/conflicts/${c.conflict_id}/resolve`, { resolution: "KEEP_EXISTING", fact_id: cand.fact_id }, "Contradiction arbitrée.")}>Retenir « {cand.value_label} » <small>({cand.source})</small></button>)}</div></li>)}</ul></div>}

    {proposed.length > 0 && <div className="dr-group"><h3>À vérifier <span className="dr-count">{proposed.length}</span></h3>
      <div className="dr-batch"><button type="button" className="secondary" disabled={busy} onClick={() => post("/validate-high", {}, "Faits à confiance élevée validés.")}>Valider ceux à confiance élevée</button><small>Les autres restent à relire un par un.</small></div>
      <ul className="dr-list">{proposed.map((f) => card(f))}</ul></div>}
    {data && !proposed.length && !validated.length && !data.conflicts?.length && <p className="panel-empty">Aucun fait extrait pour le moment. Choisissez un document puis lancez l'extraction.</p>}
    {validated.length > 0 && <div className="dr-group"><h3>Validés <span className="dr-count">{validated.length}</span></h3><ul className="dr-list">{validated.map((f) => card(f, false))}</ul></div>}
    {closed.length > 0 && <div className="dr-group"><button type="button" className="link-button" onClick={() => setShowClosed(!showClosed)}>{showClosed ? "Masquer" : "Afficher"} les faits rejetés ou obsolètes ({closed.length})</button>{showClosed && <ul className="dr-list">{closed.map((f) => card(f, false))}</ul>}</div>}
  </section>;
}

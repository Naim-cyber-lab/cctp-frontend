import { Check, CheckCheck, FileSearch, Loader2, Pencil, Sparkles, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { apiFetch } from "../api/client";
import { SourceViewer } from "./SourceViewer";
import { DocumentReview } from "./DocumentReview";
import { AnalysisWorking } from "./AnalysisProgress";
import { WorkCandidates } from "./WorkCandidates";
import "../extracted-facts.css";

// Faits extraits par l'IA (Claude) : relecture humaine. Principe : l'IA propose, jamais n'applique. Chaque fait montre son document, sa page et l'extrait ;
// rien n'est validé sans action de votre part ; un conflit ne choisit jamais de gagnant à votre place. Aucun code interne à l'écran.
const errorText = (error) => error?.detail?.message || (typeof error?.detail === "string" ? error.detail : "") || error?.message || "Une erreur est survenue";
const DOC_TYPES = [["CCTP", "CCTP"], ["NOTICE", "Notice"], ["DPGF", "DPGF / bordereau"], ["ESTIMATE", "Estimation"], ["QUOTE", "Devis"], ["TECHNICAL_SHEET", "Fiche technique"], ["REPORT", "Rapport / étude"], ["PROGRAM", "Programme"], ["OTHER", "Autre"]];
const REASONS = [["WRONG_VALUE", "Valeur erronée"], ["WRONG_SCOPE", "Ne concerne pas cet ouvrage"], ["WRONG_DOCUMENT", "Mauvais document"], ["OUTDATED_SOURCE", "Source dépassée"], ["NOT_RELEVANT", "Sans intérêt"], ["OTHER", "Autre"]];
const CONFIDENCE = { HIGH: "Confiance élevée", MEDIUM: "À vérifier", LOW: "Peu fiable" };
// Destination(s) d'un fait, déduite(s) de son concept : un fait garde UN enregistrement et peut alimenter plusieurs modules (jamais copié).
const DESTINATIONS = [["FEASIBILITY", "Faisabilité"], ["CCTP", "CCTP"], ["DPGF", "DPGF"], ["PLANNING", "Planning"]];
const DEST_LABEL = Object.fromEntries(DESTINATIONS);
const FEAS_APPLICABLE = /^project\.(area\.(affected|new_build|extension|roof|facade)|soil\.knowledge|structure\.knowledge|asbestos\.status|heritage\.constraints)$/;   // 1020 : correspondances sûres vers le cadrage
const REGISTRY_DEST = {};   // 1020 : concept → modules, alimenté par le registre d’impacts du serveur
const destinationsOf = (conceptId = "") => {
  if (REGISTRY_DEST[conceptId]?.length) return REGISTRY_DEST[conceptId];
  if (/^planning\./.test(conceptId)) return ["PLANNING"];
  if (/^(quantity|cost)\./.test(conceptId)) return ["DPGF"];
  if (/^(ouvrage|interface)\./.test(conceptId)) return ["CCTP"];
  if (["project.work_in_occupied_building", "project.phasing.required"].includes(conceptId)) return ["FEASIBILITY", "CCTP", "PLANNING"];
  if (/^(project|building)\./.test(conceptId)) return ["FEASIBILITY"];
  return ["CCTP"];
};
const READABLE =/\.(pdf|docx|txt|xlsx)$/i;
const Btn = ({ kind = "secondary", size, icon: Icon, children, ...props }) => <button type="button" className={`ef-btn ef-btn-${kind}${size ? ` ef-btn-${size}` : ""}`} {...props}>{Icon ? <Icon size={size === "lg" ? 17 : 15} strokeWidth={2.4} aria-hidden="true" /> : null}{children}</button>;

export function ExtractedFacts({ project, documents = [], onOpenCctpQuestionnaire = () => {}, onOpenWork = null, onNavigate = null }) {
  const [proposedWorks, setProposedWorks] = useState(0);
  useEffect(() => { const on = (event) => setProposedWorks(event.detail?.count || 0); window.addEventListener("calepin:work-candidates", on); return () => window.removeEventListener("calepin:work-candidates", on); }, []);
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
  const [dest, setDest] = useState("ALL");       // filtre destination : ALL | FEASIBILITY | CCTP | DPGF | PLANNING
  const [conf, setConf] = useState("ALL");       // filtre confiance : ALL | HIGH | RELIRE
  const [viewing, setViewing] = useState(null);     // { id, index } : fait dont la source est ouverte en plein écran
  const [attaching, setAttaching] = useState(null); // 1014 : { id, target } — fait validé en cours de rattachement ; target = "lot||ouvrage"
  const [focus, setFocus] = useState("");           // 1014/1015 : compteurs cliquables — "NEEDS_TARGET" filtre les faits validés à rattacher
  const projectWorks = useMemo(() => Object.entries(project.sections || {}).flatMap(([lotId, section]) => (((section?.questionnaire || {}).state || {}).works || []).map((w) => ({ lotId, workId: String(w.id), label: `${section.customTitle || section.title || lotId} › ${w.label || w.id}` }))), [project.sections]);

  const load = useCallback(async () => {
    try {
      let next = await apiFetch(base);
      // Reprise : des faits déjà validés (avant ce correctif) n'ont jamais été appliqués — on les applique sans redemander de validation.
      if (next?.application?.pending > 0) {
        try { await apiFetch(`${base}/apply`, { method: "POST", body: "{}" }); next = await apiFetch(base); window.dispatchEvent(new CustomEvent("calepin:feasibility-changed")); } catch { /* l'écran reste utilisable */ }
      }
      for (const fact of next?.facts || []) if (fact.destinations?.length) REGISTRY_DEST[fact.concept_id] = fact.destinations;
      setData(next);
    } catch (e) { setError(errorText(e)); }
  }, [base]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (!docId && readable.length) setDocId(String(readable[0].id)); }, [readable, docId]);

  const run = async (action, success) => {
    setBusy(true); setError(""); setMessage("");
    try { const result = await action(); await load(); if (result?.application) window.dispatchEvent(new CustomEvent("calepin:feasibility-changed")); if (success) setMessage(success(result)); return true; } catch (e) { setError(errorText(e)); return false; } finally { setBusy(false); }
  };
  const [candHigh, setCandHigh] = useState(0);   // 1010 : informations de l'analyse automatique à confiance élevée (publiées par l'écran de revue intégré)
  useEffect(() => { const listen = (event) => setCandHigh(Number(event.detail?.count) || 0); window.addEventListener("calepin:high-candidates", listen); return () => window.removeEventListener("calepin:high-candidates", listen); }, []);
  const [extracting, setExtracting] = useState(null);   // 1011 : { filename, type } tant que l'analyse du document tourne
  const extract = async () => {
    setExtracting({ filename: names[docId] || "", type: docType });
    try { return await extractNow(); } finally { setExtracting(null); }
  };
  const extractNow = () => run(
    () => apiFetch(`${base}/ingest`, { method: "POST", body: JSON.stringify({ attachment_id: docId, document_type: docType, domains: ["PROJECT", "BUILDING", "OUVRAGE", "PERFORMANCE"] }) }),
    (r) => (!r.created && !r.unchanged && !r.conflicts?.length) ? "Analyse terminée : aucune information exploitable n’a été identifiée dans ce document. Vous pouvez relancer l’analyse ou changer le type de document." : `${r.created} nouveau${r.created > 1 ? "x" : ""} fait${r.created > 1 ? "s" : ""} à vérifier${r.unchanged ? ` · ${r.unchanged} déjà connu${r.unchanged > 1 ? "s" : ""}` : ""}${r.conflicts?.length ? ` · ${r.conflicts.length} contradiction${r.conflicts.length > 1 ? "s" : ""} à arbitrer` : ""}${r.document?.truncated ? " · document très long : la fin n'a pas été lue" : ""}${r.failed_batches?.length ? ` · ${r.failed_batches.length} partie(s) non lue(s)` : ""}.`);
  const post = (path, body, success) => run(() => apiFetch(`${base}${path}`, { method: "POST", body: JSON.stringify(body || {}) }), success ? (r) => (typeof success === "function" ? success(r) : success) : null);
  const appliedText = (r, one) => r.applied_now > 0 ? `${one} ${r.applied_now} information${r.applied_now > 1 ? "s" : ""} appliquée${r.applied_now > 1 ? "s" : ""} au projet.` : `${one} Aucune information n'a pu être appliquée automatiquement : voir le détail ci-dessous.`;
  const saveEdit = async (fact) => {
    const value = fact.datatype === "QUANTITY" ? { type: "QUANTITY", data: Number(String(editing.value).replace(",", ".")), unit: editing.unit } : { type: fact.datatype, data: editing.value };
    if (await run(() => apiFetch(`${base}/${fact.fact_id}/modify`, { method: "POST", body: JSON.stringify({ value }) }), () => "Valeur corrigée et validée.")) setEditing(null);
  };

  // Filtres globaux (tickets 1002/1003) : destination, puis confiance — ils s'appliquent à TOUTES les sections (à vérifier, contradictions, validés, rejetés, périmés) et survivent aux actions.
  const allFacts = data?.facts || [];
  const inFilter = (item) => (dest === "ALL" || destinationsOf(item.concept_id).includes(dest)) && (conf === "ALL" || (conf === "HIGH" ? item.confidence?.level === "HIGH" : item.confidence?.level !== "HIGH"));
  const groupIds = focus && data?.ingestion?.factIds?.[focus] ? new Set(data.ingestion.factIds[focus]) : null;   // 1030 : compteur cliqué = filtre
  const facts = allFacts.filter(inFilter).filter((f) => !groupIds || groupIds.has(f.fact_id));
  const destCounts = DESTINATIONS.map(([id, label]) => [id, label, allFacts.filter((f) => destinationsOf(f.concept_id).includes(id)).length]).filter(([id, , n]) => n > 0 || ["FEASIBILITY", "CCTP", "DPGF"].includes(id));   // 1010 : les trois destinations principales restent toujours disponibles (les informations trouvées par l'analyse automatique en dépendent aussi)
  const shownConflicts = (data?.conflicts || []).filter((c) => dest === "ALL" || destinationsOf(c.concept_id).includes(dest));
  const IMPACT_STATUS = { APPLIED: "Appliqué", PROPOSED: "Proposé", NEEDS_TARGET: "Ouvrage à choisir", NO_MAPPING: "Pas encore relié", PLANNED: "À décider", NOT_APPLICABLE: "Sans objet" };
  const ORIGIN = { RULE: "règle métier", TEMPLATE: "suggestion métier" };
  const impactsBlock = (f) => (f.impacts || []).length > 0 && <div className="ef-impacts" data-fact-impacts><b>Impacts par module</b><ul>{f.impacts.map((i, n) => <li key={n} className={`is-${String(i.status).toLowerCase()}`} data-impact-module={i.module} data-impact-status={i.status}><span className="ef-impact-mod">{i.moduleLabel}</span> <span className="ef-impact-target">{i.target}</span> <span className="ef-impact-status">{IMPACT_STATUS[i.status] || i.status}</span>{ORIGIN[i.origin] && <em className="ef-impact-origin"> · {ORIGIN[i.origin]}</em>}<small>{i.note}</small>{i.module === "FEASIBILITY" && i.status === "PROPOSED" && f.status === "VALIDATED" && FEAS_APPLICABLE.test(f.concept_id) && <button type="button" className="ef-btn ef-btn-secondary ef-btn-sm" data-apply-feasibility disabled={busy} onClick={() => run(() => apiFetch(`/cctps/${project.id}/feasibility/apply-fact`, { method: "POST", body: JSON.stringify({ fact_id: f.fact_id || f.id }) }).then((r) => { window.dispatchEvent(new CustomEvent("calepin:feasibility-changed")); return r; }), (r) => `Appliqué à la Faisabilité : ${r.applied.field}.`)}>Appliquer à la Faisabilité</button>}</li>)}</ul></div>;
  const destBadge = (f) => dest === "ALL" ? <span className="ef-dest" data-fact-destination>{destinationsOf(f.concept_id).map((d) => DEST_LABEL[d]).join(" · ")}</span> : null;
  const validateVisibleHigh = () => { const list = proposed.filter((f) => f.confidence?.level === "HIGH"); return run(async () => { let applied_now = 0, application = null; for (const f of list) { const r = await apiFetch(`${base}/${f.fact_id}/validate`, { method: "POST", body: "{}" }); applied_now += r.applied_now || 0; application = r.application; } return { validated: list.map((f) => f.fact_id), applied_now, application }; }, (r) => (r.validated.length ? appliedText(r, `${r.validated.length} fait${r.validated.length > 1 ? "s" : ""} à confiance élevée validé${r.validated.length > 1 ? "s" : ""}.`) : "Aucun fait à confiance élevée dans cette vue.")); };
  const proposed = facts.filter((f) => ["PROPOSED", "EXTRACTED"].includes(f.status) && f.knowledge_status === "KNOWN");
  const validated = facts.filter((f) => f.status === "VALIDATED");
  const confirmAllHigh = async () => {
    const factHigh = proposed.filter((f) => f.confidence?.level === "HIGH").length;
    if (factHigh) await (dest === "ALL" && conf === "ALL" ? post("/validate-high", {}, (r) => (r.validated?.length ? appliedText(r, `${r.validated.length} fait${r.validated.length > 1 ? "s" : ""} à confiance élevée validé${r.validated.length > 1 ? "s" : ""}.`) : "")) : validateVisibleHigh());
    if (candHigh) await new Promise((resolve) => { window.dispatchEvent(new CustomEvent("calepin:confirm-high-candidates", { detail: { done: resolve } })); setTimeout(resolve, 15000); });
  };
  const closed = facts.filter((f) => ["REJECTED", "STALE", "SUPERSEDED"].includes(f.status));
  const sourcesOf = (f) => (f.sources || []).filter((s) => s.document_id && (s.page || s.excerpt)).map((s) => ({ attachmentId: s.document_id, page: s.page || 1, quote: s.excerpt || "", filename: names[String(s.document_id)] }));
  const reviewable = [...proposed, ...validated].filter((f) => sourcesOf(f).length);
  const closeViewer = () => { const id = viewing?.id; setViewing(null); if (id) setTimeout(() => document.querySelector(`[data-fact="${id}"]`)?.scrollIntoView({ block: "center" }), 30); };   // retour exactement à la carte ouverte
  const step = (delta) => { const i = reviewable.findIndex((f) => f.fact_id === viewing.id); const next = reviewable[i + delta]; if (next) setViewing({ id: next.fact_id, index: 0 }); };
  const decide = async (f, path, body, success) => { // décision depuis le visualiseur : on passe ensuite au fait suivant à relire
    const i = reviewable.findIndex((x) => x.fact_id === f.fact_id); const next = reviewable.slice(i + 1).find((x) => ["PROPOSED", "EXTRACTED"].includes(x.status));
    if (await post(path, body, success)) setViewing(next ? { id: next.fact_id, index: 0 } : null);
  };
  const source = (f) => { const s = f.sources?.[0] || {}; return { name: names[String(s.document_id)] || "Document", page: s.page, excerpt: s.excerpt, inferred: s.source_type === "AI_INFERENCE" }; };
  const badge = (f) => f.status === "VALIDATED" && f.applicationStatus
    ? <span className={`ef-conf ${f.applicationStatus.status === "APPLIED" ? "ef-HIGH" : f.applicationStatus.status === "ERROR" ? "ef-LOW" : "ef-MEDIUM"}`} data-fact-status={f.applicationStatus.status}>{f.applicationStatus.status === "APPLIED" && <Check size={12} strokeWidth={3} aria-hidden="true" />}{f.applicationStatus.label}</span>
    : f.status === "VALIDATED"
    ? (f.application?.status === "NEEDS_TARGET" ? <span className="ef-conf ef-MEDIUM">À rattacher à un ouvrage</span>
      : f.application?.status === "ATTACHED" ? <span className="ef-conf ef-HIGH"><Check size={12} strokeWidth={3} aria-hidden="true" />Rattaché à un ouvrage</span>
      : f.application?.status === "VALIDATED_UNMAPPED" ? <span className="ef-conf ef-MEDIUM">Validé — non rattaché au projet</span>
      : <span className="ef-conf ef-HIGH"><Check size={12} strokeWidth={3} aria-hidden="true" />{f.application?.status === "APPLIED" ? "Validé et appliqué" : "Validé"}</span>)
    : f.status === "REJECTED" ? <span className="ef-conf ef-LOW">Rejeté</span>
    : ["STALE", "SUPERSEDED"].includes(f.status) ? <span className="ef-conf ef-MEDIUM">Obsolète</span>
    : <span className={`ef-conf ef-${f.confidence?.level}`}>{CONFIDENCE[f.confidence?.level] || "À vérifier"}</span>;

  const card = (f, actions = true) => {
    const s = source(f);
    const tone = f.status === "VALIDATED" ? " is-validated" : f.status === "REJECTED" ? " is-rejected" : ["STALE", "SUPERSEDED"].includes(f.status) ? " is-closed" : "";
    return <li key={f.fact_id} className={`ef-card${tone}`} data-fact={f.fact_id}>
      <div className="dr-head"><b>{f.label}</b>{badge(f)}{destBadge(f)}{s.inferred && <span className="ef-conf ef-inferred">Déduit du document</span>}</div>
      <div className="dr-value">{f.value_label}{f.scope?.id && !["UNKNOWN", f.scope.type, f.value_label].includes(f.scope.id) ? <small className="ef-scope"> · {f.scope.id}</small> : f.scope?.id === "UNKNOWN" ? <small className="ef-scope"> · ouvrage à préciser</small> : null}</div>
      <FactDestination fact={f} base={base} onOpen={onOpenWork} onNavigate={onNavigate} impacts={f.status !== "REJECTED" ? impactsBlock(f) : null} />
      {f.status === "VALIDATED" && <FactResult base={base} fact={f} />}
      {f.status === "VALIDATED" && f.application && <p className={`ef-applied is-${String(f.application.status).toLowerCase()}`} data-fact-application={f.application.status}>{f.application.status === "APPLIED" ? <>Appliqué à : <b>{f.application.target}</b></> : f.application.reason}</p>}
      {f.status === "VALIDATED" && f.application?.status === "NEEDS_TARGET" && (attaching?.id === f.fact_id
        ? <div className="ef-edit" data-attach-panel>
          {projectWorks.length ? <><select className="ef-field" value={attaching.target} onChange={(e) => setAttaching({ ...attaching, target: e.target.value })} aria-label="Ouvrage concerné" data-attach-select><option value="">À quel ouvrage cela correspond-il ?</option>{projectWorks.map((w) => <option key={`${w.lotId}||${w.workId}`} value={`${w.lotId}||${w.workId}`}>{w.label}</option>)}</select>
            <Btn kind="primary" size="sm" icon={Check} disabled={busy || !attaching.target} data-attach-confirm onClick={async () => { const [lot_id, work_id] = attaching.target.split("||"); if (await post(`/${f.fact_id}/attach`, { lot_id, work_id }, (r) => (r.wrote_answer ? "Fait rattaché à l’ouvrage et appliqué au questionnaire." : "Fait rattaché à l’ouvrage."))) setAttaching(null); }}>Confirmer le rattachement</Btn></>
            : <div className="ef-hint" data-attach-empty><p>Aucun ouvrage correspondant n’existe encore.</p><p>Calepin peut créer un ouvrage à partir des informations du document.</p><Btn kind="primary" size="sm" data-work-create-from-fact onClick={() => window.dispatchEvent(new CustomEvent("calepin:create-work", { detail: { factId: f.fact_id } }))}>Créer l’ouvrage</Btn></div>}
          <Btn size="sm" onClick={() => setAttaching(null)}>Annuler</Btn></div>
        : <div className="ef-actions"><Btn kind="primary" size="sm" disabled={busy} data-attach-open={f.fact_id} onClick={() => setAttaching({ id: f.fact_id, target: "" })}>Rattacher à un ouvrage</Btn></div>)}
      <ul className="dr-sources"><li><b>{s.name}</b>{s.page ? ` · page ${s.page}` : ""}{s.excerpt ? <q className="ef-excerpt">{s.excerpt}</q> : null}</li></ul>
      {sourcesOf(f).length > 0 && <div className="ef-source-row">{sourcesOf(f).length > 1 && <small>{sourcesOf(f).length} sources trouvées</small>}
        {sourcesOf(f).map((src, i) => <Btn key={i} kind="secondary" size="sm" icon={FileSearch} onClick={() => setViewing({ id: f.fact_id, index: i })} data-view-source={f.fact_id}>{sourcesOf(f).length > 1 ? `Source ${i + 1}${src.page ? ` — page ${src.page}` : ""}` : "Voir la source"}</Btn>)}</div>}
      {actions && f.status !== "VALIDATED" && (editing?.id === f.fact_id ? <div className="ef-edit">
        {f.options ? <select className="ef-field" value={editing.value} onChange={(e) => setEditing({ ...editing, value: e.target.value })} aria-label="Nouvelle valeur">{f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
          : <input className="ef-field" value={editing.value} onChange={(e) => setEditing({ ...editing, value: e.target.value })} aria-label="Nouvelle valeur" />}
        {f.datatype === "QUANTITY" && <input className="ef-field ef-unit" value={editing.unit} onChange={(e) => setEditing({ ...editing, unit: e.target.value })} aria-label="Unité" />}
        <Btn kind="primary" size="sm" icon={Check} disabled={busy} onClick={() => saveEdit(f)}>Enregistrer</Btn><Btn size="sm" onClick={() => setEditing(null)}>Annuler</Btn></div>
        : rejecting?.id === f.fact_id ? <div className="ef-edit"><select className="ef-field" value={rejecting.reason} onChange={(e) => setRejecting({ ...rejecting, reason: e.target.value })} aria-label="Motif du rejet">{REASONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          <Btn kind="primary" size="sm" icon={X} disabled={busy} onClick={async () => { if (await post(`/${f.fact_id}/reject`, { reason: rejecting.reason }, "Fait rejeté.")) setRejecting(null); }}>Confirmer le rejet</Btn><Btn size="sm" onClick={() => setRejecting(null)}>Annuler</Btn></div>
          : <div className="ef-actions"><Btn kind="primary" size="sm" icon={Check} disabled={busy} onClick={() => post(`/${f.fact_id}/validate`, {}, (r) => appliedText(r, "Fait validé."))}>Valider</Btn>
            <Btn size="sm" icon={Pencil} disabled={busy} onClick={() => setEditing({ id: f.fact_id, value: f.options ? (f.value?.data ?? f.options[0].value) : (f.value?.data ?? ""), unit: f.value?.unit || "" })}>Corriger</Btn>
            <span className="ef-spacer" /><Btn kind="ghost" size="sm" icon={X} disabled={busy} onClick={() => setRejecting({ id: f.fact_id, reason: "WRONG_VALUE" })}>Rejeter</Btn></div>)}
    </li>;
  };

  return <section className="dr ef" data-extracted-facts aria-label="Faits extraits par l'IA">
    <div><span className="eyebrow">ANALYSE PAR L'IA</span><h2 className="dr-compact-title">Faits extraits de vos documents</h2>
      <p>L'IA lit le document et propose des informations avec leur source. Rien n'est appliqué au projet tant que vous ne l'avez pas validé.</p></div>
    <div className="ef-extract">
      <select className="ef-field" value={docId} onChange={(e) => setDocId(e.target.value)} disabled={busy || !readable.length} aria-label="Document à analyser">{readable.length ? readable.map((d) => <option key={d.id} value={d.id}>{d.filename}</option>) : <option value="">Aucun document lisible (PDF, Word, Excel, texte)</option>}</select>
      <select className="ef-field ef-type" value={docType} onChange={(e) => setDocType(e.target.value)} disabled={busy} aria-label="Type de document">{DOC_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      <Btn kind="primary" size="lg" icon={busy ? Loader2 : Sparkles} disabled={busy || !docId} onClick={extract}>{busy ? "Analyse en cours…" : "Extraire les faits"}</Btn>
    </div>
    {extracting && <AnalysisWorking filename={extracting.filename} documentType={extracting.type} />}
    {error && <div className="ef-feedback is-error" role="alert">{error}</div>}{message && <div className="ef-feedback" role="status"><Check size={16} strokeWidth={2.6} aria-hidden="true" />{message}</div>}

    {documents.length > 0 && <div className="ef-filters" data-ef-filters>
      <div className="ef-tabs" role="tablist" aria-label="Destination des faits"><button type="button" role="tab" aria-selected={dest === "ALL"} className={`ef-tab${dest === "ALL" ? " on" : ""}`} data-ef-dest="ALL" onClick={() => setDest("ALL")}>Tous <i>{allFacts.length}</i></button>
        {destCounts.map(([id, label, n]) => <button key={id} type="button" role="tab" aria-selected={dest === id} className={`ef-tab${dest === id ? " on" : ""}`} data-ef-dest={id} onClick={() => setDest(id)}>{label} <i>{n}</i></button>)}</div>
      <div className="ef-conf-filter" role="group" aria-label="Confiance">{[["ALL", "Toute confiance"], ["HIGH", "Confiance élevée"], ["RELIRE", "À relire"]].map(([id, label]) => <button key={id} type="button" className={`ef-chip${conf === id ? " on" : ""}`} data-ef-conf={id} onClick={() => setConf(id)}>{label}</button>)}</div>
    </div>}
    {data?.ingestion && <IngestionSummary summary={data.ingestion} focus={focus} onFocus={setFocus} />}
    {data && <ResultsView base={base} facts={allFacts} names={names} summary={data.ingestion} />}
    <DocumentReview embedded destination={dest} confidence={conf} project={project} documents={documents} onOpenCctpQuestionnaire={onOpenCctpQuestionnaire} />
    {shownConflicts.length > 0 && <div className="dr-group" data-conflict-group><h3>Valeurs contradictoires <span className="dr-count">{shownConflicts.length}</span></h3><p className="ef-hint">Deux sources donnent des valeurs différentes : choisissez celle à retenir.</p>
      <ul className="dr-list">{shownConflicts.map((c) => <li key={c.conflict_id} className="ef-card is-conflict" data-conflict={c.conflict_id}><div className="dr-head"><b>{c.label}</b><span className="ef-conf ef-LOW">Contradiction</span>{dest === "ALL" && <span className="ef-dest">{destinationsOf(c.concept_id).map((d) => DEST_LABEL[d]).join(" · ")}</span>}</div>
        <div className="ef-actions">{c.candidates.map((cand) => <Btn key={cand.fact_id} size="sm" icon={Check} disabled={busy} onClick={() => post(`/conflicts/${c.conflict_id}/resolve`, { resolution: "KEEP_EXISTING", fact_id: cand.fact_id }, "Contradiction arbitrée.")}>Retenir « {cand.value_label} » <small>({String(cand.source || "").replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i, (id) => names[id] || "Document").replace(/ p\.(\d+)/, " · page $1")})</small></Btn>)}</div></li>)}</ul></div>}

    {(proposed.filter((f) => f.confidence?.level === "HIGH").length + candHigh) > 0 && <div className="ef-bulk" data-ef-bulk>
      <Btn kind="bulk" size="sm" icon={CheckCheck} disabled={busy} data-dr-validate-high data-ef-confirm-all onClick={confirmAllHigh}>Confirmer les {proposed.filter((f) => f.confidence?.level === "HIGH").length + candHigh} information{(proposed.filter((f) => f.confidence?.level === "HIGH").length + candHigh) > 1 ? "s" : ""} à confiance élevée{dest !== "ALL" ? ` (${DEST_LABEL[dest]})` : ""}</Btn><small>Une seule confirmation valide les faits et les informations de l'analyse. Les autres restent à relire une par une.</small></div>}
    {proposed.length > 0 && <div className="dr-group"><h3>À vérifier <span className="dr-count">{proposed.length}</span></h3>
      <ul className="dr-list">{proposed.map((f) => card(f))}</ul></div>}
    {data && !proposed.length && !validated.length && !shownConflicts.length && !closed.length && <p className="ef-empty">{allFacts.length ? "Aucun fait ne correspond à ces filtres." : "Aucun fait extrait pour le moment. Choisissez un document puis lancez l'extraction."}</p>}
    {data && <WorkCandidates base={base} data={data} names={names} onChanged={load} onOpenQuestionnaire={onOpenCctpQuestionnaire} onOpenWork={onOpenWork} />}
    {validated.length > 0 && <div className="dr-group"><h3>{validated.length} fait{validated.length > 1 ? "s" : ""} validé{validated.length > 1 ? "s" : ""}</h3>
      {data?.application && <ul className="ef-tally" data-application-summary><li className="ok"><b>{data.application.applied}</b> appliqué{data.application.applied > 1 ? "s" : ""} au projet</li>
        {proposedWorks > 0 && <li><button type="button" className="ef-count-link" data-count-proposed-works onClick={() => document.querySelector("[data-work-candidate]")?.scrollIntoView({ behavior: "smooth", block: "center" })}><b>{proposedWorks}</b> ouvrage{proposedWorks > 1 ? "s" : ""} proposé{proposedWorks > 1 ? "s" : ""}</button></li>}
        {data.application.attached > 0 && <li className="ok"><b>{data.application.attached}</b> rattaché{data.application.attached > 1 ? "s" : ""} à un ouvrage</li>}
        {data.application.needs_target > 0 && <li><button type="button" className={`ef-count-link${focus === "NEEDS_TARGET" ? " on" : ""}`} data-count-needs-target aria-pressed={focus === "NEEDS_TARGET"} onClick={() => setFocus(focus === "NEEDS_TARGET" ? "" : "NEEDS_TARGET")}><b>{data.application.needs_target}</b> à rattacher à un ouvrage{focus === "NEEDS_TARGET" ? " (filtre actif)" : ""}</button></li>}
        {data.application.unmapped > 0 && <li><b>{data.application.unmapped}</b> sans champ de destination (mapping manquant ou arbitrage)</li>}
        {data.application.conflicts > 0 && <li className="warn"><button type="button" className="ef-count-link" data-count-conflicts onClick={() => document.querySelector("[data-conflict-group]")?.scrollIntoView({ block: "start", behavior: "smooth" })}><b>{data.application.conflicts}</b> contradiction{data.application.conflicts > 1 ? "s" : ""} à résoudre</button></li>}</ul>}<ul className="dr-list">{validated.filter((f) => focus !== "NEEDS_TARGET" || f.application?.status === "NEEDS_TARGET").map((f) => card(f, false))}</ul></div>}
    {closed.length > 0 && <div className="dr-group"><Btn kind="link" onClick={() => setShowClosed(!showClosed)}>{showClosed ? "Masquer" : "Afficher"} les faits rejetés ou obsolètes ({closed.length})</Btn>{showClosed && <ul className="dr-list">{closed.map((f) => card(f, false))}</ul>}</div>}
    {viewing && (() => {
      const f = allFacts.find((x) => x.fact_id === viewing.id); const list = f ? sourcesOf(f) : [];
      if (!f || !list.length) return null;
      const at = reviewable.findIndex((x) => x.fact_id === f.fact_id), src = list[Math.min(viewing.index, list.length - 1)];
      const open = ["PROPOSED", "EXTRACTED"].includes(f.status);
      return <SourceViewer cctpId={project.id} source={src} onClose={closeViewer} position={at >= 0 ? `Fait ${at + 1} sur ${reviewable.length}` : ""}
        onPrev={at > 0 ? () => step(-1) : null} onNext={at >= 0 && at < reviewable.length - 1 ? () => step(1) : null}>
        <div className="sv-fact" data-source-fact><h3>Fait extrait</h3><b>{f.label}</b><div className="sv-value">{f.value_label}</div>{badge(f)}</div>
        {list.length > 1 && <div><h3>{list.length} sources trouvées</h3><div className="sv-sources">{list.map((s, i) => <button key={i} type="button" className={i === viewing.index ? "on" : ""} onClick={() => setViewing({ id: f.fact_id, index: i })}>Source {i + 1} — page {s.page}</button>)}</div></div>}
        {src.quote && <div><h3>Extrait cité</h3><blockquote className="sv-quote">{src.quote}</blockquote></div>}
        {f.status === "VALIDATED" && f.application && <p className={`ef-applied is-${String(f.application.status).toLowerCase()}`}>{f.application.status === "APPLIED" ? <>Appliqué à : <b>{f.application.target}</b></> : f.application.reason}</p>}
        {open && <div className="sv-actions"><Btn kind="primary" size="sm" icon={Check} disabled={busy} onClick={() => decide(f, `/${f.fact_id}/validate`, {}, (r) => appliedText(r, "Fait validé."))}>Valider</Btn>
          <Btn size="sm" icon={Pencil} disabled={busy} onClick={() => { setEditing({ id: f.fact_id, value: f.options ? (f.value?.data ?? f.options[0].value) : (f.value?.data ?? ""), unit: f.value?.unit || "" }); closeViewer(); }}>Corriger</Btn>
          <Btn kind="ghost" size="sm" icon={X} disabled={busy} onClick={() => decide(f, `/${f.fact_id}/reject`, { reason: "WRONG_VALUE" }, "Fait rejeté.")}>Rejeter</Btn></div>}
        {error && <div className="ef-feedback is-error" role="alert">{error}</div>}
      </SourceViewer>;
    })()}
  </section>;
}

// 1030 — destination précise, calculée avant validation : module, lot, ouvrage, étape, question exacte, réponse actuelle / proposée, impacts des contrats.
const STATE_TONE = { QUESTION_MAPPED: "ok", PROJECT_FIELD_MAPPED: "ok", WORK_ITEM_IDENTITY_MAPPED: "ok", WORK_ITEM_REQUIRED: "warn", AMBIGUOUS_TARGET: "warn", QUESTION_MAPPING_MISSING: "err", IMPACT_EXECUTION_ERROR: "err", REFERENCE_ONLY: "muted" };
const answerText = (v) => (v === null || v === undefined || v === "" ? "—" : Array.isArray(v) ? v.join(", ") : String(v));
function FactDestination({ fact, base, onOpen, onNavigate = null, impacts = null }) {
  const d = fact.destination;
  // 1035 §1 : un seul bloc « Destination » ; les impacts par module y sont intégrés (plus de bloc « Sera utilisé dans » séparé).
  if (!d) return impacts;
  const preview = base && fact.status !== "REJECTED" ? <FactPreview base={base} fact={fact} /> : null;
  const imp = d.impacts || {};
  const consequences = [imp.cctp && ["CCTP", `bloc ${imp.cctp.block || "—"} : ${imp.cctp.effect || ""}`], imp.dpgf?.hasImpact && ["DPGF", imp.dpgf.effect], imp.planning?.hasImpact && ["Planning", imp.planning.effect], imp.control?.hasImpact && ["Contrôle", imp.control.effect],
    ...((imp.modules || []).map((m) => [m.title, m.effect]))].filter(Boolean);
  const proof = fact.applicationStatus?.proof;
  const target = proof?.workId ? { workId: proof.workId, questionId: proof.questionId } : d.work ? { workId: d.work.id, questionId: d.questionId === "family" ? "Q-W01" : d.questionId } : null;
  return <div className={`ef-destination is-${STATE_TONE[d.state] || "muted"}`} data-fact-destination-state={d.state} data-fact-question={d.questionId || ""}>
    <div className="ef-dest-head"><b>Destination</b> <span className="ef-dest-state">{d.stateLabel}</span></div>
    <dl className="ef-dest-grid">
      {d.module && <><dt>Module</dt><dd>{d.module}</dd></>}
      {d.lotLabel && <><dt>Lot</dt><dd>{d.lotLabel}</dd></>}
      {(d.work || d.workCandidate) && <><dt>Ouvrage</dt><dd data-dest-work>{d.work ? d.work.label : <>« {d.workCandidate} » <small>(candidat)</small></>}</dd></>}
      {d.step && <><dt>Étape</dt><dd>{d.step}</dd></>}
      {d.label && <><dt>{d.fieldId ? "Champ" : "Question"}</dt><dd data-dest-label>{d.label}</dd></>}
      {(d.questionId || d.fieldId) && <><dt>Réponse actuelle</dt><dd data-dest-current>{answerText(d.currentAnswer)}</dd><dt>Réponse proposée</dt><dd data-dest-proposed>{answerText(d.proposedAnswer)}</dd></>}
    </dl>
    {(d.otherDestinations || []).length > 0 && <details className="ef-more" data-dest-others open><summary>Cette information renseigne aussi {d.otherDestinations.length} autre{d.otherDestinations.length > 1 ? "s" : ""} question{d.otherDestinations.length > 1 ? "s" : ""}</summary><ul className="ef-dest-impacts">{d.otherDestinations.map((o) => <li key={o.questionId} data-dest-other={o.questionId}><b>{o.label}</b>{o.step ? <small> — {o.step}</small> : null}<br/>Réponse actuelle : {o.currentAnswer ?? "—"} · Réponse proposée : {o.applies ? String(o.proposedAnswer) : <i>{o.note}</i>}</li>)}</ul></details>}
    {consequences.length > 0 && <details className="ef-more" data-dest-more><summary>Autres conséquences prévues ({consequences.length})</summary><ul className="ef-dest-impacts" data-dest-impacts>{consequences.map(([m, e], i) => <li key={i}><b>{m}</b> — {e}</li>)}</ul></details>}
    {imp.note && <small className="ef-dest-note">{imp.note}</small>}
    {impacts}
    {preview}
    <FactLinks fact={fact} onOpen={onOpen} onNavigate={onNavigate} />
    {d.situation && d.situation.kind !== "RECOGNIZED" && <div className={`ef-situation is-${d.situation.kind.toLowerCase()}`} data-fact-situation={d.situation.kind}>
      <b>{d.situation.title}</b>{d.situation.action && <span> — {d.situation.action}</span>}
    </div>}
    {d.reason && <details className="ef-diag" data-dest-diagnostic><summary>Détail technique</summary>
      <p className="ef-dest-reason" data-dest-reason>{d.reason}</p>
      {d.diagnostic && <small>État : {d.diagnostic.state} · concept : {d.diagnostic.concept}{d.diagnostic.v2Concept ? ` (${d.diagnostic.v2Concept})` : ""} · référentiel : {d.diagnostic.mappingVersion}{d.diagnostic.questionId ? ` · question : ${d.diagnostic.questionId}` : ""}</small>}
    </details>}
    {fact.applicationStatus?.note && <p className="ef-dest-reason">{fact.applicationStatus.note}</p>}
    {target && d.lotId && onOpen && fact.status === "VALIDATED" && <button type="button" className="link-button" data-fact-open-question={d.questionId} onClick={() => onOpen(d.lotId, target)}>{proof ? "Voir la question renseignée" : "Voir la question"}</button>}
    {d.state === "PROJECT_FIELD_MAPPED" && proof && <small className="ef-dest-note" data-fact-proof>Enregistré dans les informations générales (aussi lues par la Faisabilité) : « {answerText(proof.value)} »</small>}
  </div>;
}

const SUMMARY = [["extracted", "faits extraits"], ["validated", "validés"], ["applied", "effectivement appliqués"], ["cctpAnswers", "réponses CCTP préremplies"], ["feasibilityFields", "champs Informations générales / Faisabilité"],
  ["dpgfProposals", "propositions DPGF"], ["planningProposals", "propositions Planning"], ["toAttach", "restant à rattacher"], ["mappingErrors", "mappings en erreur"]];
function IngestionSummary({ summary, focus, onFocus }) {
  const c = summary.counts || {};
  return <div className="ef-summary" data-ingestion-summary>
    <b>Synthèse de l’ingestion</b> <small>{c.worksCreated || 0} ouvrage{c.worksCreated > 1 ? "s" : ""} créé{c.worksCreated > 1 ? "s" : ""} · {c.worksFilled || 0} renseigné{c.worksFilled > 1 ? "s" : ""} depuis les documents · un même fait peut alimenter plusieurs destinations</small>
    <ul>{SUMMARY.map(([key, label]) => <li key={key}><button type="button" className={`ef-count-link${focus === key ? " on" : ""}`} data-ingestion-count={key} aria-pressed={focus === key} onClick={() => onFocus(focus === key ? "" : key)}><b>{c[key] || 0}</b> {label}</button></li>)}</ul>
    {focus && SUMMARY.some(([k]) => k === focus) && <small data-ingestion-filter>Filtre actif : {SUMMARY.find(([k]) => k === focus)[1]} — <button type="button" className="link-button" onClick={() => onFocus("")}>tout afficher</button></small>}
  </div>;
}

// 1035 §3 — aperçu des conséquences RÉELLES d'un fait avant validation (vrais moteurs, sur copie : rien n'est enregistré).
const PV_STATUS = { APPLIED: "Déjà appliqué", SIMULATED: "Produit par ce fait", CONDITIONAL: "Conditionnel", NOT_TRIGGERED: "Non déclenché", TO_IMPLEMENT: "À implémenter", NO_DIRECT: "Aucun impact direct", REMOVED_IN_SIMULATION: "Retiré" };
const PV_NATURE = { ADDED: "Ajout", MODIFIED: "Modification", REMOVED: "Suppression" };
export function previewLines(d) {
  const lines = [];
  if (d?.kind === "question") {
    for (const c of d.cctp || []) lines.push({ module: "CCTP", status: c.status, title: [c.blockName || c.article, c.position].filter(Boolean).join(" · "), nature: PV_NATURE[c.nature] || c.natureText, text: (c.simulatedText || []).join(" ") });
    for (const i of d.dpgf || []) lines.push({ module: "DPGF", status: i.status, title: i.label, nature: i.change === "REMOVES" ? "Retrait" : "Poste proposé", text: i.detail || "" });
    for (const i of d.planning || []) lines.push({ module: "Planning", status: i.status, title: i.label, nature: "Activité", text: i.detail || "" });
    for (const i of d.control || []) lines.push({ module: "Contrôle", status: i.status, title: i.label, nature: "Point de contrôle", text: i.detail || "" });
    for (const m of d.modules || []) if (m.status === "TO_IMPLEMENT") lines.push({ module: m.title, status: m.status, title: "", nature: "", text: "Déclaré dans le référentiel, mais le moteur ne produit pas encore cet effet : rien ne sera généré." });
  } else if (d?.kind === "feasibility") {
    for (const m of d.modules || []) if (!["NO_DIRECT"].includes(m.status)) lines.push({ module: m.title, status: m.status, title: m.statusText, nature: "", text: m.text || m.declaredEffect || "" });
    for (const p of d.points || []) lines.push({ module: "Points à traiter", status: p.status || "SIMULATED", title: p.title || p.label || "Point à traiter", nature: "", text: p.text || p.detail || "" });
    for (const n of d.notice || []) lines.push({ module: "Notice", status: n.status || "SIMULATED", title: n.title || "Passage de la Notice", nature: "", text: n.text || (n.lines || []).join(" ") || "" });
  }
  return lines;
}
function FactPreview({ base, fact }) {
  const [state, setState] = useState({ open: false, loading: false, data: null, error: "" });
  const toggle = async () => {
    if (state.open) return setState((s) => ({ ...s, open: false }));
    setState((s) => ({ ...s, open: true, loading: !s.data, error: "" }));
    if (state.data) return;
    try { const data = await apiFetch(`${base}/${fact.fact_id}/preview`); setState({ open: true, loading: false, data, error: "" }); }
    catch (e) { setState({ open: true, loading: false, data: null, error: errorText(e) }); }
  };
  const d = state.data;
  const lines = previewLines(d);
  return <div className="ef-preview" data-fact-preview={fact.fact_id}>
    <button type="button" className="link-button" data-fact-preview-toggle aria-expanded={state.open} onClick={toggle}>{state.open ? "Masquer les conséquences" : "Voir les conséquences avant de valider"}</button>
    {state.open && <div className="ef-preview-body" data-fact-preview-body>
      {state.loading && <small>Calcul des conséquences…</small>}
      {state.error && <small className="ef-dest-reason" role="alert">{state.error}</small>}
      {d && <>
        <small className="ef-dest-note">{d.conditional ? "Simulation conditionnelle : l’ouvrage n’est pas encore confirmé, ces effets ne se produiront qu’une fois l’ouvrage créé ou rattaché. " : ""}Rien n’est enregistré tant que vous n’avez pas validé.</small>
        {lines.length > 0 ? <ul className="ef-preview-list" data-preview-lines>{lines.map((l, i) => <li key={i} data-preview-status={l.status}><b>{l.module}</b> <span className={`ef-conf ${l.status === "TO_IMPLEMENT" ? "ef-MEDIUM" : "ef-HIGH"}`}>{PV_STATUS[l.status] || l.status}</span>{l.title ? <> — {l.title}</> : null}{l.nature ? <small> ({l.nature})</small> : null}{l.text ? <q className="ef-excerpt">{l.text}</q> : null}</li>)}</ul>
          : <p className="ef-dest-note" data-preview-empty>{d.reason && d.reason !== fact.destination?.reason ? d.reason : "Aucune conséquence ne peut être calculée à ce stade : ni texte CCTP, ni poste DPGF, ni activité Planning n’est produit tant que la destination n’est pas complète."}</p>}
      </>}
    </div>}
  </div>;
}

// 1035 §4 — liens directs vers la destination réelle : bon lot, bon ouvrage, bonne question surlignée ; champ de Faisabilité surligné ; modules DPGF / Planning.
// Une destination qui n'existe pas encore ne donne pas un lien mort : on propose de la créer ou de la rattacher.
function flash(selector, tries = 40) {
  const el = document.querySelector(selector);
  if (el) { el.scrollIntoView({ block: "center", behavior: "smooth" }); const box = el.closest("label, li, section, div") || el; box.classList.add("ef-flash"); setTimeout(() => box.classList.remove("ef-flash"), 3500); return; }
  if (tries > 0) setTimeout(() => flash(selector, tries - 1), 150);
}
function FactLinks({ fact, onOpen, onNavigate }) {
  const d = fact.destination || {};
  const imp = d.impacts || {};
  const links = [];
  const impacted = (name) => (imp.modules || []).some((m) => m.hasImpact && (m.module === name)) ;
  if (d.state === "PROJECT_FIELD_MAPPED" && onNavigate) {
    links.push(["project-field", "Voir l’information projet", () => { onNavigate("feasibility"); if (d.feasibilityKey) flash(`[data-feas-field-key-anchor="${d.feasibilityKey}"]`); }]);
    if (impacted("notice")) links.push(["notice", "Voir dans la Notice", () => { onNavigate("feasibility"); }]);
  }
  const hasWork = d.work && d.lotId && d.questionId;
  if (hasWork && onOpen) links.push(["question", "Voir la question", () => onOpen(d.lotId, { workId: d.work.id, questionId: d.questionId === "family" ? "Q-W01" : d.questionId })]);
  if (hasWork && onNavigate) links.push(["cctp", "Voir dans le CCTP", () => onNavigate("cctp")]);
  if (d.workCandidate && !d.work) links.push(["create-work", "Créer ou rattacher l’ouvrage", () => document.querySelector("[data-work-candidate]")?.scrollIntoView({ behavior: "smooth", block: "center" })]);
  if (imp.dpgf?.hasImpact && onNavigate) links.push(["dpgf", "Voir le poste DPGF", () => onNavigate("estimate")]);
  if (imp.planning?.hasImpact && onNavigate) links.push(["planning", "Voir l’activité Planning", () => onNavigate("planning")]);
  if (!links.length) return null;
  return <div className="ef-links" data-fact-links>{links.map(([id, label, run]) => <button key={id} type="button" className="link-button" data-fact-link={id} onClick={run}>{label}</button>)}</div>;
}

// 1035 §5 — confirmation du résultat d'un fait validé : on distingue information validée, réponse appliquée (valeur réellement présente à destination), impact exécuté, proposition à confirmer, application bloquée, erreur.
const RESULT_STATE = { APPLIED: ["Réponse appliquée", "ef-HIGH"], ARBITRATION: ["Proposition à confirmer", "ef-MEDIUM"], TARGET_TO_CONFIRM: ["Proposition à confirmer", "ef-MEDIUM"], BLOCKED: ["Application bloquée", "ef-LOW"], ERROR: ["Erreur d’application", "ef-LOW"], PENDING: ["Application en attente", "ef-MEDIUM"], REFERENCE: ["Conservé comme référence", "ef-MEDIUM"] };
function FactResult({ base, fact }) {
  const st = fact.applicationStatus?.status;
  const proof = fact.applicationStatus?.proof;
  const [exec, setExec] = useState(null);   // impacts réellement exécutés (moteurs, valeur déjà enregistrée)
  useEffect(() => {
    if (st !== "APPLIED") return undefined;
    let live = true;
    apiFetch(`${base}/${fact.fact_id}/preview`).then((d) => { if (live) setExec(previewLines(d).filter((l) => l.status === "APPLIED")); }).catch(() => { if (live) setExec([]); });
    return () => { live = false; };
  }, [base, fact.fact_id, st]);
  const [label, tone] = RESULT_STATE[st] || ["Information validée", "ef-MEDIUM"];
  const d = fact.destination || {};
  return <div className="ef-result" data-fact-result={st || "VALIDATED"}>
    <span className="ef-conf ef-HIGH" data-result-validated><Check size={12} strokeWidth={3} aria-hidden="true" />Information validée</span>{" "}
    <span className={`ef-conf ${tone}`} data-result-state>{label}</span>
    {proof && <p className="ef-result-line" data-result-recorded>Enregistré : <b>{answerText(proof.value)}</b>{d.label ? <> dans « {d.label} »</> : null}{d.work?.label ? <> · ouvrage « {d.work.label} »</> : null}{d.lotLabel ? <> · {d.lotLabel}</> : null}</p>}
    {fact.applicationStatus?.note && st !== "APPLIED" && <p className="ef-dest-reason">{fact.applicationStatus.note}</p>}
    {exec && exec.length > 0 && <ul className="ef-preview-list" data-result-executed>{exec.map((l, i) => <li key={i}><b>Impact exécuté — {l.module}</b>{l.title ? <> : {l.title}</> : null}{l.text ? <q className="ef-excerpt">{l.text}</q> : null}</li>)}</ul>}
    {st === "APPLIED" && exec && exec.length === 0 && <small className="ef-dest-note" data-result-no-impact>Aucun autre module n’est modifié par cette réponse pour l’instant.</small>}
  </div>;
}

// 1035 §6 — vue Résultats : ce que l'ingestion a RÉELLEMENT produit (valeurs présentes à destination), regroupable ; les effets sur CCTP / Notice / DPGF / Planning sont mesurés en relançant les moteurs, jamais déduits des contrats.
const GROUPS = [["module", "Module"], ["lot", "Lot"], ["ouvrage", "Ouvrage"], ["document", "Document source"]];
function ResultsView({ base, facts, names, summary }) {
  const applied = facts.filter((f) => f.applicationStatus?.status === "APPLIED" && f.applicationStatus.proof);
  const [open, setOpen] = useState(null);     // catégorie dépliée
  const [group, setGroup] = useState("module");
  const [effects, setEffects] = useState(null);
  const [measuring, setMeasuring] = useState(false);
  if (!applied.length) return null;
  const dest = (f) => f.destination || {};
  const docOf = (f) => { const s = (f.sources || []).find((x) => x.document_id); return s ? (names[String(s.document_id)] || "Document") : "Sans document"; };
  const CATEGORIES = [
    ["general", "Informations générales renseignées", (f) => dest(f).state === "PROJECT_FIELD_MAPPED"],
    ["feasibility", "Champs de Faisabilité préremplis", (f) => dest(f).state === "PROJECT_FIELD_MAPPED" && !!dest(f).feasibilityKey],
    ["cctp", "Réponses du questionnaire CCTP préremplies", (f) => dest(f).state !== "PROJECT_FIELD_MAPPED" && dest(f).questionId && dest(f).questionId !== "family"],
    ["works", "Ouvrages créés ou enrichis", (f) => !!dest(f).work],
  ];
  const lists = Object.fromEntries(CATEGORIES.map(([id, , pred]) => [id, applied.filter(pred)]));
  const worksCount = new Set(lists.works.map((f) => dest(f).work.id)).size;
  const keyOf = (f) => group === "lot" ? (dest(f).lotLabel || "Projet") : group === "ouvrage" ? (dest(f).work?.label || "Projet (hors ouvrage)") : group === "document" ? docOf(f) : (dest(f).module || "Autre");
  const grouped = open ? Object.entries((lists[open] || []).reduce((acc, f) => { (acc[keyOf(f)] ||= []).push(f); return acc; }, {})) : [];
  const measure = async () => {
    setMeasuring(true);
    const total = { CCTP: 0, Notice: 0, "Points à traiter": 0, Estimation: 0, DPGF: 0, Planning: 0, Contrôle: 0 };
    for (const f of applied.slice(0, 80)) {
      try { for (const l of previewLines(await apiFetch(`${base}/${f.fact_id}/preview`)).filter((x) => x.status === "APPLIED")) { const k = /estimation/i.test(l.module) ? "Estimation" : (l.module in total ? l.module : null); if (k) total[k]++; } } catch { /* un fait sans aperçu n'est pas compté */ }
    }
    setEffects(total); setMeasuring(false);
  };
  return <div className="ef-results" data-ingestion-results>
    <div className="ef-results-head"><b>Résultats de l’ingestion</b> <small>Uniquement ce qui est réellement présent dans le projet.</small>
      <span className="ef-group" role="group" aria-label="Regrouper par">{GROUPS.map(([id, label]) => <button key={id} type="button" className={`ef-count-link${group === id ? " on" : ""}`} aria-pressed={group === id} data-results-group={id} onClick={() => setGroup(id)}>{label}</button>)}</span></div>
    <ul className="ef-results-counts">{CATEGORIES.map(([id, label]) => { const n = id === "works" ? worksCount : lists[id].length; return <li key={id}><button type="button" className={`ef-count-link${open === id ? " on" : ""}`} aria-pressed={open === id} data-results-count={id} disabled={!n} onClick={() => setOpen(open === id ? null : id)}><b>{n}</b> {label.toLowerCase()}</button></li>; })}
      <li><small>{summary?.counts?.worksCreated || 0} ouvrage(s) créé(s) par l’ingestion</small></li></ul>
    <div className="ef-results-effects">{effects
      ? <ul className="ef-results-counts" data-results-effects>{Object.entries(effects).map(([k, n]) => <li key={k}><b>{n}</b> {k} modifié{n > 1 ? "s" : ""} par les réponses appliquées</li>)}</ul>
      : <button type="button" className="link-button" data-results-measure disabled={measuring} onClick={measure}>{measuring ? "Mesure en cours…" : "Mesurer les effets réels sur le CCTP, la Notice, la DPGF et le Planning"}</button>}</div>
    {open && <div data-results-list>{grouped.map(([name, items]) => <div key={name} className="ef-results-group"><h4>{name} <span className="dr-count">{items.length}</span></h4>
      <ul>{items.map((f) => <li key={f.fact_id} data-result-item><b>{dest(f).label || f.label}</b> : {answerText(f.applicationStatus.proof.value)} <small>{[dest(f).lotLabel, dest(f).work?.label, docOf(f) + (f.sources?.[0]?.page ? " p." + f.sources[0].page : "")].filter(Boolean).join(" · ")}</small></li>)}</ul></div>)}</div>}
  </div>;
}

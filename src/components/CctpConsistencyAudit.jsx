import { CheckCircle2, ChevronDown, CircleAlert, Info, RefreshCw, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { openDeliverable } from "../utils/openDeliverable";
import { decideCctpConsistencyIssue, getCctpConsistencyAudit, runCctpConsistencyAudit } from "../api/client";
import "../dce-quality.css";

const EMPTY = { count: 0, high: 0, issues: [], checkedLotDetails: [], rules: [], regulatory: null };
const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;

function lastRunLabel(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const time = date.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  const same = date.toDateString() === new Date().toDateString();
  return same ? `aujourd’hui à ${time}` : `le ${date.toLocaleDateString("fr-FR")} à ${time}`;
}

/** Contrôle qualité du DCE (ticket 999). Le message principal est calculé depuis les résultats réels :
 *  erreur > à vérifier > limite de couverture (lot vide, comparaison impossible) > rien à signaler.
 *  Un lot vide est une limite de couverture, jamais une anomalie métier ; aucun code interne n'est affiché. */
export function CctpConsistencyAudit({ project, lotTitles = {}, onOpenLot, onOpenDocuments }) {
  const [filter, setFilter] = useState("ALL");
  const [audit, setAudit] = useState(EMPTY);
  const [open, setOpen] = useState(true), [auditing, setAuditing] = useState(false), [auditMessage, setAuditMessage] = useState("");
  const selectedLotCount = Array.isArray(project.selected) ? project.selected.length : 0;
  const refreshAudit = () => getCctpConsistencyAudit(project.id).then(setAudit).catch(() => setAudit(EMPTY));
  useEffect(() => { refreshAudit(); }, [project.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const runAudit = async () => {
    setAuditing(true); setAuditMessage("");
    try { const result = await runCctpConsistencyAudit(project.id); setAudit((current) => ({ ...current, ...result })); await refreshAudit(); }
    catch (reason) { setAuditMessage(`Impossible de relancer l’analyse : ${reason.message || "erreur serveur"}`); }
    finally { setAuditing(false); }
  };
  const ignoreIssue = async (issueId) => { await decideCctpConsistencyIssue(project.id, issueId, "ignore"); await refreshAudit(); };

  // Nom métier du lot : jamais « Lot 06 » quand le lot a un titre dans le projet.
  const lotName = (lotId, fallback) => {
    const section = project.sections?.[lotId];
    return lotTitles[lotId] || section?.customTitle || section?.title || fallback || `Lot ${lotId}`;
  };

  const issues = audit.issues || [];
  const coverage = issues.filter((issue) => issue.checkType === "EMPTY_LOT");
  const real = issues.filter((issue) => issue.checkType !== "EMPTY_LOT");
  const errors = real.filter((issue) => issue.severity === "HIGH");
  const toCheck = real.filter((issue) => issue.severity === "MEDIUM");
  const infos = real.filter((issue) => issue.severity === "LOW");
  const partial = coverage.length > 0 || audit.canCompareLots === false;

  let tone = "clean", title = "Aucun problème détecté", text = "Les contrôles disponibles ont été effectués sur les lots renseignés.", Icon = CheckCircle2;
  if (selectedLotCount === 0) { tone = "partial"; title = "Aucun lot sélectionné"; text = "Ajoutez un lot et renseignez son contenu : Calepin pourra alors vérifier ses prescriptions et les comparer aux autres lots."; Icon = Info; }
  else if (errors.length) { tone = "critical"; title = "Des incohérences ont été détectées"; text = "Vérifiez les points ci-dessous avant de finaliser le dossier."; Icon = CircleAlert; }
  else if (toCheck.length) { tone = "warning"; title = "Certains points doivent être vérifiés"; text = "Ces points demandent une validation de votre part avant de finaliser le dossier."; Icon = TriangleAlert; }
  else if (partial) { tone = "partial"; title = "Contrôle partiel"; text = coverage.length ? "Certains lots ne sont pas encore suffisamment renseignés pour effectuer tous les contrôles." : "Les contrôles inter-lots seront disponibles lorsque plusieurs lots contiendront du texte."; Icon = Info; }
  else if (infos.length) { text = "Aucune incohérence détectée ; quelques informations sont à lire ci-dessous."; }

  const visible = real.filter((issue) => filter === "ALL" || issue.severity === filter);
  const showFilters = real.length > 1 && [errors, toCheck, infos].filter((list) => list.length).length > 1;
  const written = audit.checkedLots || 0, selected = audit.selectedLots || audit.checkedLots || selectedLotCount;
  const when = lastRunLabel(audit.summary?.lastRunAt);

  return <section className={`dq-card dq-${tone}`} data-cctp-consistency-audit>
    <header className="dq-head">
      <span className="dq-icon" aria-hidden="true"><Icon size={20} /></span>
      <div className="dq-title">
        <small>Contrôle qualité du DCE</small>
        <h3 data-quality-status={tone}>{title}</h3>
        <p>{text}</p>
      </div>
      <button type="button" className="dq-toggle" aria-expanded={open} aria-label={open ? "Réduire le contrôle qualité" : "Déplier le contrôle qualité"} onClick={() => setOpen(!open)}><ChevronDown size={18} className={open ? "is-open" : ""} /></button>
    </header>

    {open && <>
      {selectedLotCount > 0 && <ul className="dq-stats" data-quality-summary>
        <li><b>{selected}</b><span>lot{selected > 1 ? "s" : ""} sélectionné{selected > 1 ? "s" : ""}</span></li>
        <li><b>{written}</b><span>lot{written > 1 ? "s" : ""} suffisamment rédigé{written > 1 ? "s" : ""}</span></li>
        <li className={errors.length ? "has" : ""}><b data-quality-count="errors">{errors.length}</b><span>erreur{errors.length > 1 ? "s" : ""}</span></li>
        <li className={toCheck.length ? "has" : ""}><b data-quality-count="toCheck">{toCheck.length}</b><span>à vérifier</span></li>
        <li><b data-quality-count="info">{infos.length + coverage.length}</b><span>information{infos.length + coverage.length > 1 ? "s" : ""}</span></li>
      </ul>}

      {selectedLotCount > 0 && audit.canCompareLots === false && <div className="dq-cross"><b>Contrôle inter-lots : non disponible</b><span>Au moins deux lots rédigés sont nécessaires pour comparer leurs prescriptions. Rédigez ou ajoutez un deuxième lot pour l’activer.</span></div>}
      {partial && audit.canCompareLots !== false && <p className="dq-note">Aucune incohérence détectée dans les éléments analysables. Contrôle global non encore possible.</p>}

      {coverage.length > 0 && <div className="dq-coverage">{coverage.map((issue) => {
        const lotId = issue.evidence?.[0]?.lotId;
        const name = lotName(lotId, issue.evidence?.[0]?.lotTitle);
        return <article key={issue.id} className="dq-lot" data-quality-severity="INFO">
          <span className="dq-lot-icon" aria-hidden="true"><Info size={16} /></span>
          <div><b>{name}</b><p>Ce lot n’est pas encore rédigé. Il ne peut pas encore être inclus dans les contrôles qualité.</p></div>
          <button type="button" className="dq-btn primary" data-quality-open="LOT" onClick={() => onOpenLot?.(lotId)}>Rédiger le lot</button>
        </article>;
      })}</div>}

      {showFilters && <div className="dq-filters" data-quality-filters role="group" aria-label="Filtrer les résultats">
        {[["ALL", "Tous", real.length], ["HIGH", "Erreurs", errors.length], ["MEDIUM", "À vérifier", toCheck.length], ["LOW", "Infos", infos.length]].filter(([key, , n]) => key === "ALL" || n > 0).map(([key, label, n]) => <button key={key} type="button" className={`dq-chip ${filter === key ? "on" : ""}`} data-quality-filter={key} onClick={() => setFilter(key)}>{label} <i>{n}</i></button>)}
      </div>}

      {visible.length > 0 && <div className="dq-list">{visible.map((issue) => <article key={issue.id} className={`dq-issue sev-${issue.severity.toLowerCase()}`}>
        <header><span className="dq-sev" data-quality-severity={issue.severity}>{issue.severity === "HIGH" ? "Erreur" : issue.severity === "LOW" ? "Information" : "À vérifier"}</span><h4>{issue.title}</h4></header>
        <p>{issue.message}</p>
        <div className="dq-evidence">{(issue.evidence || []).map((evidence) => <blockquote key={`${issue.id}-${evidence.lotId}-${evidence.excerpt}`}><b>{evidence.lotId ? lotName(evidence.lotId, evidence.lotTitle) : evidence.lotTitle}</b><p>{evidence.excerpt}</p>{evidence.target?.type === "DOCUMENT_CONFLICT" ? <button type="button" className="dq-link" data-quality-open="DOCUMENT_CONFLICT" onClick={() => onOpenDocuments?.()}>Résoudre le conflit</button> : <button type="button" className="dq-link" data-quality-open={evidence.target?.type || "LOT"} onClick={() => { const link = evidence.target?.type === "QUESTION" ? openDeliverable("question", evidence.target) : openDeliverable("cctp", { lotId: evidence.lotId, text: String(evidence.excerpt || "").replace(/^…|…$/g, "").trim() }); if (link) link.go(); else onOpenLot?.(evidence.lotId); }}>{evidence.target?.type === "QUESTION" ? openDeliverable("question", evidence.target)?.label || "Voir la question" : "Voir le passage du CCTP"}</button>}</blockquote>)}</div>
        <footer>{issue.suggestion && <small>{issue.suggestion}</small>}<button type="button" className="dq-link muted" onClick={() => ignoreIssue(issue.id)}>Ignorer avec justification</button></footer>
      </article>)}</div>}

      {audit.checkedLotDetails?.length > 0 && <details className="dq-more"><summary>Détail des contrôles effectués</summary>
        <ul className="dq-rules">{(audit.rules || []).map((rule) => <li key={rule.key}><b>{rule.label}</b><small>{rule.description}</small></li>)}</ul>
        <h5>Lots pris en compte</h5>
        <ul>{audit.checkedLotDetails.map((lot) => <li key={lot.id}><b>{lotName(lot.id, lot.title)}</b> <small>{lot.characters.toLocaleString("fr-FR")} caractères lus</small></li>)}</ul>
        <p className="dq-muted">{audit.regulatory?.referencesFound > 0 ? `${plural(audit.regulatory.referencesFound, "référence réglementaire retrouvée", "références réglementaires retrouvées")} dans le texte.` : "Aucune référence réglementaire citée explicitement dans le texte analysé."} Ce contrôle ne remplace pas une vérification de conformité complète par un professionnel.</p>
      </details>}
    </>}

    <footer className="dq-foot">
      <small title={audit.summary?.lastRunAt ? new Date(audit.summary.lastRunAt).toLocaleString("fr-FR") : ""}>{when ? `Dernier contrôle : ${when}` : ""}</small>
      {auditMessage && <small className="dq-msg" role="status">{auditMessage}</small>}
      <button type="button" className="dq-btn ghost" disabled={auditing} onClick={runAudit}><RefreshCw size={14} className={auditing ? "spin" : ""} /> {auditing ? "Analyse…" : "Relancer l’analyse"}</button>
    </footer>
  </section>;
}

import { ChevronDown, CircleAlert, CircleCheck, Info, RefreshCw, TriangleAlert } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { openDeliverable } from "../utils/openDeliverable";
import { decideCctpConsistencyIssue, getCctpConsistencyAudit, getConsistencyHistory, runCctpConsistencyAudit } from "../api/client";
import { ACTION, ConsistencyFix } from "./ConsistencyFix";
import "../dce-quality.css";

const EMPTY = { issues: [], checkedLotDetails: [], rules: [], regulatory: null };
const LEVELS = [["HIGH", "Erreurs", CircleAlert], ["MEDIUM", "À vérifier", TriangleAlert], ["LOW", "Informations", Info]];
const EVENT = { DETECTED: "Détectée", CORRECTED: "Corrigée", RESOLVED: "Résolue", JUSTIFIED: "Écart justifié", REOPENED: "Rouverte", CHANGED: "Modification" };
const many = (n, one, more) => `${n} ${n > 1 ? more : one}`;
const when = (value) => { const date = new Date(value); return Number.isNaN(date.getTime()) ? "" : `${date.toLocaleDateString("fr-FR")} à ${date.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`; };
const lotOf = (issue) => { const lots = [...new Set((issue.evidence || []).map((row) => row.lotId || ""))]; return lots.length > 1 ? "*" : lots[0] || ""; };
const worksOf = (issue) => [...new Set((issue.evidence || []).map((row) => row.work).filter(Boolean))];

function Row({ issue, onOpen, onAction }) {
  const values = (issue.evidence || []).filter((row) => row.value), actions = issue.actions || [], main = actions.find((one) => one !== "justify"), next = actions.find((one) => one !== main && ACTION[one] && one !== "justify");
  const label = { text: "Voir le passage", lot: "Ouvrir le lot", documents: "Choisir la valeur", framing: "Corriger le cadrage", ...ACTION };
  return <article className="dq-row" data-quality-issue={issue.checkType} data-quality-severity={issue.severity}>
    <div className="dq-row-text">
      <h5>{issue.title}</h5>
      {values.length > 1 ? <ul className="dq-values" data-quality-values>{values.map((row, index) => <li key={index}><b>{row.value}</b> <span>{[row.work, row.location, row.origin === "TEXT" ? "texte du CCTP" : row.origin === "ANSWER" ? "réponse" : ""].filter(Boolean).join(", ")}</span></li>)}</ul> : <p>{issue.message}</p>}
    </div>
    <div className="dq-row-actions">
      {main && <button type="button" className="dq-btn primary" data-quality-action={main} onClick={() => onAction(main)}>{label[main]}</button>}
      {next && <button type="button" className="dq-btn ghost" data-quality-action={next} onClick={() => onAction(next)}>{label[next]}</button>}
      {actions.includes("justify") && <button type="button" className="dq-link" data-quality-action="justify" onClick={() => onAction("justify")}>Justifier l’écart</button>}
      {actions.length > 0 && <button type="button" className="dq-link" data-quality-action="sources" onClick={onOpen}>Sources</button>}
    </div>
  </article>;
}

/** Contrôle qualité du DCE : fermé par défaut avec ses compteurs, une ligne par anomalie, et la correction sur place. */
export function CctpConsistencyAudit({ project, lotTitles = {}, onOpenLot, onOpenDocuments, onProjectChanged, compact = false, beforeFix }) {
  const [audit, setAudit] = useState(EMPTY), [open, setOpen] = useState(false), [auditing, setAuditing] = useState(false), [message, setMessage] = useState("");
  const [filters, setFilters] = useState({ lot: "", work: "", type: "", level: "" }), [fixing, setFixing] = useState(null), [history, setHistory] = useState(null);
  const lots = Array.isArray(project.selected) ? project.selected.length : 0;
  const refresh = () => getCctpConsistencyAudit(project.id, true).then((found) => { setAudit(found); setMessage(""); }, (reason) => setMessage(`Le contrôle qualité n’a pas pu être chargé : ${reason.message || "erreur du serveur"}`));
  useEffect(() => { refresh(); }, [project.id, project.updatedAt]); // eslint-disable-line react-hooks/exhaustive-deps
  const run = async () => { setAuditing(true); try { await runCctpConsistencyAudit(project.id); await refresh(); } catch (reason) { setMessage(`Impossible de relancer le contrôle : ${reason.message || "erreur du serveur"}`); } finally { setAuditing(false); } };
  const lotName = (id, fallback) => (id === "*" ? "Plusieurs lots" : lotTitles[id] || project.sections?.[id]?.customTitle || project.sections?.[id]?.title || fallback || (id ? `Lot ${id}` : "Documents du projet"));
  const all = audit.issues || [], issues = all.filter((issue) => issue.status === "OPEN"), justified = all.filter((issue) => issue.status === "IGNORED");
  const count = (level) => issues.filter((issue) => issue.severity === level).length, errors = count("HIGH"), toCheck = count("MEDIUM"), infos = count("LOW");
  const choices = useMemo(() => ({ lot: [...new Map(issues.map((issue) => [lotOf(issue), lotName(lotOf(issue), issue.evidence?.[0]?.lotTitle)]))], work: [...new Set(issues.flatMap(worksOf))].sort((a, b) => a.localeCompare(b, "fr")).map((name) => [name, name]), type: [...new Map(issues.map((issue) => [issue.checkType, issue.checkLabel]))], level: LEVELS.filter(([level]) => count(level)).map(([level, label]) => [level, label]) }), [audit]); // eslint-disable-line react-hooks/exhaustive-deps
  const active = Object.fromEntries(Object.entries(filters).map(([key, value]) => [key, choices[key].some(([id]) => id === value) ? value : ""]));
  const shown = issues.filter((issue) => (!active.lot || lotOf(issue) === active.lot) && (!active.work || worksOf(issue).includes(active.work)) && (!active.type || issue.checkType === active.type) && (!active.level || issue.severity === active.level));
  const partial = lots > 0 && audit.canCompareLots === false;
  const tone = !lots ? "partial" : errors ? "critical" : toCheck ? "warning" : partial || infos ? "partial" : "clean";
  const title = !lots ? "Aucun lot sélectionné" : errors ? many(errors, "erreur à corriger", "erreurs à corriger") : toCheck ? many(toCheck, "point à vérifier", "points à vérifier") : infos ? "Aucune erreur détectée" : "Aucun problème détecté";
  const Icon = tone === "critical" ? CircleAlert : tone === "warning" ? TriangleAlert : tone === "clean" ? CircleCheck : Info;
  // depuis la rédaction, le texte en cours est enregistré avant toute correction faite par le serveur
  const openFix = async (issue, start) => { if (beforeFix && (await beforeFix()) === false) return; setFixing({ issue, start }); };
  const act = (issue, action) => {
    const row = issue.evidence?.[0] || {};
    if (action === "documents") onOpenDocuments?.(row.target?.type === "DOCUMENT_CONFLICT");
    else if (action === "lot") onOpenLot?.(row.lotId);
    else if (action === "framing") openDeliverable("field", { fieldKey: { site_occupation: "occupied_site", operation_nature: "project_nature" }[issue.checkType] })?.go();
    else if (action === "text") { const passage = (issue.evidence || []).find((one) => one.origin === "TEXT") || row, link = openDeliverable("cctp", { lotId: passage.lotId, text: String(passage.excerpt || "").replace(/^…|…$/g, "").trim() }); if (link) link.go(); else onOpenLot?.(passage.lotId); }
    else openFix(issue, action);
  };
  const decide = async (issue, action, note = "") => { await decideCctpConsistencyIssue(project.id, issue.id, action, note); await refresh(); };
  const loadHistory = (event) => { if (event.currentTarget.open) getConsistencyHistory(project.id).then((found) => setHistory(found.events), () => setHistory([])); };

  return <section className={`dq-card dq-${tone} ${compact ? "dq-compact" : ""}`} data-cctp-consistency-audit>
    <header className="dq-head">
      <span className="dq-icon" aria-hidden="true"><Icon size={20} /></span>
      <div className="dq-title"><small>Contrôle qualité du DCE</small><h3 data-quality-status={tone}>{title}</h3></div>
      {lots > 0 && <ul className="dq-stats" data-quality-summary>
        <li className={errors ? "bad" : ""}><b data-quality-count="errors">{errors}</b> {errors > 1 ? "erreurs" : "erreur"}</li>
        <li className={toCheck ? "has" : ""}><b data-quality-count="toCheck">{toCheck}</b> à vérifier</li>
        <li><b data-quality-count="info">{infos}</b> {infos > 1 ? "informations" : "information"}</li>
      </ul>}
      <button type="button" className="dq-toggle" aria-expanded={open} aria-label={open ? "Fermer le contrôle qualité" : "Ouvrir le contrôle qualité"} onClick={() => setOpen(!open)}><ChevronDown size={18} className={open ? "is-open" : ""} /></button>
    </header>
    {message && <p className="dq-msg" role="alert">{message}</p>}

    {open && <>
      {issues.length > 3 && <div className="dq-filters" data-quality-filters role="group" aria-label="Filtrer les anomalies">
        {[["lot", "Tous les lots"], ["work", "Tous les ouvrages"], ["type", "Tous les contrôles"], ["level", "Toutes les gravités"]].filter(([key]) => choices[key].length > 1).map(([key, label]) => <select key={key} data-quality-filter={key} aria-label={label} value={active[key]} onChange={(event) => setFilters((now) => ({ ...now, [key]: event.target.value }))}><option value="">{label}</option>{choices[key].map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>)}
      </div>}
      {LEVELS.map(([level, label]) => { const rows = shown.filter((issue) => issue.severity === level), groups = [...new Set(rows.map(lotOf))];
        return rows.length > 0 && <details key={level} className={`dq-group sev-${level.toLowerCase()}`} data-quality-group={level} open={level !== "LOW" || (!errors && !toCheck)}>
          <summary>{label} <i>{rows.length}</i></summary>
          {groups.map((lot) => <div key={lot} className="dq-lot-group"><h4>{lotName(lot, rows.find((issue) => lotOf(issue) === lot).evidence?.[0]?.lotTitle)}</h4>{rows.filter((issue) => lotOf(issue) === lot).map((issue) => <Row key={issue.id} issue={issue} onAction={(action) => act(issue, action)} onOpen={() => openFix(issue, "sources")} />)}</div>)}
        </details>; })}
      {issues.length > 0 && shown.length === 0 && <p className="dq-note">Aucune anomalie ne correspond à ces filtres.</p>}
      {justified.length > 0 && <details className="dq-group" data-quality-group="JUSTIFIED"><summary>Écarts justifiés <i>{justified.length}</i></summary>{justified.map((issue) => <article key={issue.id} className="dq-row"><div className="dq-row-text"><h5>{issue.title}</h5><p>{issue.resolutionNote || "Sans explication"}</p></div><div className="dq-row-actions"><button type="button" className="dq-link" data-quality-reopen onClick={() => decide(issue, "reopen").catch((reason) => setMessage(reason.message))}>Rouvrir</button></div></article>)}</details>}
      {partial && <p className="dq-note" data-quality-single>Un seul lot est rédigé : la comparaison entre lots n’est pas encore possible.</p>}
      <details className="dq-more" onToggle={loadHistory} data-quality-history><summary>Historique</summary>{!history ? <p className="dq-muted">Chargement…</p> : history.length ? <ul>{history.map((event) => <li key={event.id} data-quality-event={event.kind}><b>{EVENT[event.kind] || event.kind}</b> {event.title}{event.detail && <span>{event.detail}</span>}<small>{when(event.at)}{event.by ? `, ${event.by}` : ""}</small></li>)}</ul> : <p className="dq-muted">Aucun événement pour l’instant.</p>}</details>
      {audit.checkedLotDetails?.length > 0 && <details className="dq-more"><summary>Détail des contrôles effectués</summary>
        <ul>{(audit.rules || []).map((rule) => <li key={rule.key}><b>{rule.label}</b><small>{rule.description}</small></li>)}</ul>
        <p className="dq-muted">Lots lus : {audit.checkedLotDetails.map((lot) => lotName(lot.id, lot.title)).join(", ")}. {audit.regulatory?.referencesFound > 0 ? `${many(audit.regulatory.referencesFound, "référence réglementaire retrouvée", "références réglementaires retrouvées")} dans le texte.` : "Aucune référence réglementaire citée dans le texte."} Ce contrôle ne remplace pas la vérification d’un professionnel.</p>
      </details>}
      <footer className="dq-foot"><small>{audit.summary?.lastRunAt ? `Dernier contrôle le ${when(audit.summary.lastRunAt)}` : ""}</small><button type="button" className="dq-btn ghost" data-quality-run disabled={auditing} onClick={run}><RefreshCw size={14} className={auditing ? "spin" : ""} /> {auditing ? "Contrôle…" : "Relancer le contrôle"}</button></footer>
    </>}
    {fixing && <ConsistencyFix key={fixing.issue.id} projectId={project.id} issue={fixing.issue} start={fixing.start} lotName={lotName} onClose={() => setFixing(null)} onDone={async () => { await refresh(); await onProjectChanged?.(); }} onJustify={async (note) => { await decide(fixing.issue, "ignore", note); setFixing(null); }} onOpenDocuments={onOpenDocuments} onOpenLot={onOpenLot} />}
  </section>;
}

import { useEffect, useState } from "react";
import { AlertTriangle, Check, CircleHelp } from "lucide-react";
import { checkWorkCompatibility } from "../api/client";
import "../reused-work.css";

const show = (value) => (Array.isArray(value) ? value.join(", ") : String(value ?? ""));
const filled = (value) => show(value).trim() !== "";
const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;

/** Contrôles de tous les ouvrages du lot, relancés peu après chaque réponse. Sans réseau, on garde le dernier résultat : ce contrôle n'empêche jamais de travailler. */
export function useCompatibility(projectId, state) {
  const [result, setResult] = useState({ works: {}, requirements: 0 });
  const key = JSON.stringify([state.works, state.project?.["Q-P09"], state.templateOrigin]);
  useEffect(() => {
    if (!projectId || !state.works?.length) { setResult({ works: {}, requirements: 0 }); return undefined; }
    let live = true;
    const timer = setTimeout(() => checkWorkCompatibility(projectId, { works: state.works, project: state.project || {}, origins: state.templateOrigin || {} }).then((data) => live && setResult(data), () => {}), 700);
    return () => { live = false; clearTimeout(timer); };
  }, [projectId, key]); // eslint-disable-line react-hooks/exhaustive-deps
  return result;
}

const LOOK = { CONFLICT: ["À corriger", AlertTriangle], CHECK: ["À vérifier", CircleHelp], OK: ["Conforme", Check] };

/** Alertes d'un ouvrage face aux exigences du projet : ce qui est demandé, ce qui est prévu, et la source. */
export function CompatibilityAlerts({ rows = [], onOpenProof, onGo }) {
  if (!rows.length) return null;
  const open = rows.filter((row) => row.status !== "OK"), fine = rows.filter((row) => row.status === "OK");
  return (
    <section className="rw-alerts" data-compatibility aria-label="Comparaison avec les exigences du projet">
      <b>{open.length ? `Comparaison avec votre projet : ${plural(open.length, "point à regarder", "points à regarder")}` : "Comparaison avec votre projet : exigences atteintes"}</b>
      <ul>{[...open, ...fine].map((row, i) => {
        const [label, Icon] = LOOK[row.status];
        return <li key={i} className={`is-${row.status.toLowerCase()}`} data-compatibility-row={row.status}><Icon size={16} aria-hidden="true" /><div><span><em>{label}</em> {row.message}</span>
          {row.excerpt && <small>« {row.excerpt.slice(0, 160)} »{row.page ? `, page ${row.page}` : ""}</small>}
          <p>{row.status !== "OK" && onGo && <button type="button" data-compatibility-go onClick={() => onGo(row.questionId)}>Voir la réponse</button>}{row.documentId && onOpenProof && <button type="button" onClick={() => onOpenProof({ documentId: row.documentId, page: row.page, excerpt: row.excerpt })}>Voir la source</button>}</p></div></li>;
      })}</ul>
    </section>
  );
}

/** BIB-07 : le même questionnaire, réduit à ce qui demande une décision. Quatre états par réponse : reprise de l'agence, lue dans les documents du projet, à vérifier, manquante. */
export function ReusedWork({ work, origin, toAdapt = 0, adapt, labels, renderField, onSaveModel, alerts = [], fromDocuments = [], doubts = [], missing = [], onGo, onOpenProof, onOrigin }) {
  const [open, setOpen] = useState(false);
  const values = origin.values || {}, taken = Object.keys(values).filter((id) => filled(work.answers[id]));
  const changed = taken.filter((id) => show(work.answers[id]) !== show(values[id]));
  const accepted = origin.accepted || {};
  const keyOf = (row) => `${row.questionId}|${row.topic}`, signature = (row) => `${row.message}|${show(work.answers[row.questionId])}`;
  const verify = alerts.filter((row) => row.status !== "OK" && accepted[keyOf(row)] !== signature(row));   // une nouvelle exigence du projet rouvre un point déjà accepté
  const kept = alerts.filter((row) => row.status !== "OK" && accepted[keyOf(row)] === signature(row));
  const conflicts = verify.filter((row) => row.status === "CONFLICT"), light = verify.filter((row) => row.status !== "CONFLICT");
  const left = adapt.filter((id) => !filled(work.answers[id])), others = missing.filter((id) => !adapt.includes(id));
  const unsure = new Set([...verify.map((row) => row.questionId), ...doubts]);
  const ready = [...new Set([...taken, ...fromDocuments, ...adapt.filter((id) => filled(work.answers[id]))])].filter((id) => !unsure.has(id));
  const toCheck = verify.length + doubts.length, toFill = left.length + others.length, total = ready.length + toCheck + toFill;
  const agencyCount = ready.filter((id) => taken.includes(id) && !changed.includes(id) && !fromDocuments.includes(id)).length, documentCount = ready.filter((id) => fromDocuments.includes(id)).length;
  const lines = show(values["Q-CPL01"]).split("\n").filter(Boolean).length;
  const print = JSON.stringify(Object.entries(work.answers).filter(([, value]) => filled(value)).map(([id, value]) => [id, show(value)]).sort()), validated = origin.validated?.print === print && !verify.length && !doubts.length;
  const accept = (rows) => ({ accepted: { ...accepted, ...Object.fromEntries(rows.map((row) => [keyOf(row), signature(row)])) } });
  const blocked = conflicts.length + doubts.length;
  const point = (row) => <li key={keyOf(row)} data-reused-check={row.questionId}>
    <b>{row.topic}</b><span>{row.required ? `${origin.templateId ? "Votre modèle" : "Ancien ouvrage"} : ${row.planned || "rien d’indiqué"}. Documents du projet : ${row.required}${row.page ? `, page ${row.page}` : ""}.` : row.message}</span>
    <em className={row.status === "CONFLICT" ? "is-conflict" : ""}>{row.status === "CONFLICT" ? "Divergence à trancher" : "À vérifier"}</em>
    <p>{onGo && <button type="button" onClick={() => onGo(row.questionId)}>Modifier</button>}<button type="button" data-reused-accept onClick={() => onOrigin?.(accept([row]))}>{row.status === "CONFLICT" ? "Garder quand même" : "C’est bon"}</button>{row.documentId && onOpenProof && <button type="button" onClick={() => onOpenProof({ documentId: row.documentId, page: row.page, excerpt: row.excerpt })}>Voir la source</button>}</p></li>;
  return (
    <section className="rw" data-reused-work>
      <header><div><b>{origin.templateId ? "Modèle réutilisé" : "Ouvrage réutilisé"}</b><small>{origin.past || origin.templateName}</small></div><span data-reused-left className={validated ? "" : toCheck + left.length + toAdapt ? "is-open" : ""}>{validated ? "Validé" : Math.max(left.length, toAdapt) ? plural(Math.max(left.length, toAdapt), "information à adapter", "informations à adapter") : toCheck ? plural(toCheck, "point à vérifier", "points à vérifier") : "Prêt pour ce projet"}</span></header>
      <dl className="rw-counts" data-reused-counts><div><dd data-count-ready>{ready.length}</dd><dt>{ready.length > 1 ? "Préremplies" : "Préremplie"}</dt></div><div className={toCheck ? "is-check" : ""}><dd data-count-check>{toCheck}</dd><dt>À vérifier</dt></div><div><dd data-count-fill>{toFill}</dd><dt>À compléter</dt></div></dl>
      <div className="rw-bar" role="progressbar" aria-label="Avancement de l’ouvrage repris" aria-valuemin={0} aria-valuemax={total} aria-valuenow={ready.length}><i style={{ width: `${total ? (ready.length / total) * 100 : 0}%` }} /></div>
      {(toCheck > 0 || adapt.length > 0 || others.length > 0) && <h5>Ce qui demande votre attention</h5>}
      {(verify.length > 0 || doubts.length > 0) && <ul className="rw-points">{[...conflicts, ...light].map(point)}
        {doubts.map((id) => <li key={id} data-reused-doubt={id}><b>{labels[id] || id}</b><span>Lecture incertaine : la réponse n’est pas encore utilisée.</span><em>À confirmer</em>{onGo && <p><button type="button" onClick={() => onGo(id)}>Voir</button></p>}</li>)}</ul>}
      {adapt.length > 0 && <div className="rw-fields">{adapt.map((id) => <div key={id} data-reused-adapt={id}>{renderField(id)}</div>)}</div>}
      {others.length > 0 && <div className="rw-missing" data-reused-missing><b>Sans réponse</b><ul>{others.slice(0, 5).map((id) => <li key={id}><button type="button" onClick={() => onGo?.(id)}>{labels[id] || id}</button></li>)}</ul>{others.length > 5 && <small>Et {plural(others.length - 5, "autre question", "autres questions")} dans les étapes suivantes.</small>}</div>}
      <div className="rw-known"><p>{[agencyCount && plural(agencyCount, "réponse vient de votre agence", "réponses viennent de votre agence"), documentCount && plural(documentCount, "lue dans les documents du projet", "lues dans les documents du projet")].filter(Boolean).join(", ")}{agencyCount + documentCount > 0 && ". "}{lines > 0 ? `Dont ${plural(lines, "prescription recopiée", "prescriptions recopiées")} telles quelles dans le CCTP : un nom, un lieu ou une norme de l’ancien projet peut s’y trouver.` : ""}</p>
        {changed.length > 0 && <p data-reused-changed>{plural(changed.length, "réponse modifiée", "réponses modifiées")} ici. Le modèle d’origine n’a pas changé.</p>}</div>
      {open && <dl data-reused-list>{[...new Set([...taken, ...fromDocuments])].map((id) => <div key={id}><dt>{labels[id] || id}<small>{changed.includes(id) ? "Modifiée ici" : fromDocuments.includes(id) ? "Documents du projet" : "Votre agence"}</small></dt><dd>{show(work.answers[id])}{onGo && <button type="button" onClick={() => onGo(id)}>Modifier</button>}</dd></div>)}</dl>}
      {kept.length > 0 && <p data-reused-kept>{plural(kept.length, "point accepté", "points acceptés")} par vous : {kept.map((row) => row.topic.toLowerCase()).join(", ")}.</p>}
      <div className="rw-actions"><button type="button" aria-expanded={open} data-reused-all onClick={() => setOpen(!open)}>{open ? "Masquer les réponses" : "Voir toutes les réponses"}</button>{changed.length > 0 && onSaveModel && <button type="button" data-reused-save onClick={onSaveModel}>{origin.templateId ? "Proposer au modèle de l’agence" : "Enregistrer comme modèle"}</button>}
        {validated ? <span data-reused-validated><Check size={16} aria-hidden="true" /> Validé le {new Date(origin.validated.at).toLocaleDateString("fr-FR")}</span> : <button type="button" className="is-primary" data-reused-validate disabled={blocked > 0} onClick={() => onOrigin?.({ ...accept(light), validated: { at: new Date().toISOString(), print } })}>Valider l’ouvrage</button>}</div>
      {!validated && <small className="rw-why">{blocked > 0 ? "Tranchez d’abord les divergences et les réponses à confirmer." : `Valide en une fois les ${ready.length} réponses connues${light.length ? ` et ${plural(light.length, "point à vérifier", "points à vérifier")}` : ""}.${toFill ? " Ce qui manque reste à compléter." : ""}`}</small>}
    </section>
  );
}

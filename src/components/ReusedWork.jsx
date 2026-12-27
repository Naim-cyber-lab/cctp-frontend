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

/** « Modèle réutilisé » : ce qui a été repris, ce qui reste propre à ce projet. */
export function ReusedWork({ work, origin, adapt, labels, renderField, onSaveModel }) {
  const [open, setOpen] = useState(false);
  const values = origin.values || {}, taken = Object.keys(values);
  const changed = taken.filter((id) => show(work.answers[id]) !== show(values[id]));
  const left = adapt.filter((id) => !filled(work.answers[id]));
  const done = taken.length + adapt.length - left.length, total = taken.length + adapt.length;
  const lines = show(values["Q-CPL01"]).split("\n").filter(Boolean).length;
  return (
    <section className="rw" data-reused-work>
      <header><div><b>{origin.templateId ? "Modèle réutilisé" : "Ouvrage réutilisé"}</b><small>{origin.past || origin.templateName}</small></div><span data-reused-left>{left.length ? plural(left.length, "information à adapter", "informations à adapter") : "Prêt pour ce projet"}</span></header>
      <div className="rw-bar" role="progressbar" aria-label="Avancement de l’ouvrage repris" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}><i style={{ width: `${total ? (done / total) * 100 : 0}%` }} /></div>
      <div className="rw-cols">
        <div><h5>Réponses reprises ({taken.length})</h5>
          <p>{lines > 0 ? `Dont ${plural(lines, "prescription recopiée", "prescriptions recopiées")} telles quelles dans le CCTP. ` : ""}Relisez-les : un nom, un lieu ou une norme de l’ancien projet peut s’y trouver.</p>
          {changed.length > 0 && <p data-reused-changed>{plural(changed.length, "réponse modifiée", "réponses modifiées")} ici. Le modèle d’origine n’a pas changé.</p>}
          <div className="rw-actions"><button type="button" aria-expanded={open} data-reused-all onClick={() => setOpen(!open)}>{open ? "Masquer les réponses" : "Voir toutes les réponses"}</button>{changed.length > 0 && onSaveModel && <button type="button" data-reused-save onClick={onSaveModel}>Enregistrer comme modèle</button>}</div></div>
        <div><h5>Informations à adapter ({left.length})</h5><div className="rw-fields">{adapt.map((id) => <div key={id} data-reused-adapt={id}>{renderField(id)}</div>)}</div></div>
      </div>
      {open && <dl data-reused-list>{taken.map((id) => <div key={id}><dt>{labels[id] || id}{changed.includes(id) && <em>Modifiée</em>}</dt><dd>{filled(work.answers[id]) ? show(work.answers[id]) : "Vide"}</dd></div>)}</dl>}
    </section>
  );
}

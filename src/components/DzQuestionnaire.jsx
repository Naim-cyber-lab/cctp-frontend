import { useEffect, useMemo, useState } from "react";
import { apiFetch } from "../api/client";
import DzDeliverables from "./DzDeliverables";

const STATUS = { INCOMPLETE: "Incomplet", READY_WITH_CONFIRMATIONS: "Prêt, avec points à confirmer", READY: "Prêt", CONFLICT: "Conflit à résoudre" };
const impactLabel = { CANONICAL_FACT: "la définition de l’ouvrage", SPECIFICATION: "les prescriptions techniques", DESCRIPTIVE_ITEM: "le devis descriptif", PRICE_ITEM: "le BPU / DQE", PRICE_VARIANT: "le BPU / DQE", INTERFACE: "les interfaces avec les autres lots", PLANNING_ACTIVITY: "le planning", PLANNING_DEPENDENCY: "le planning", CONTROL_POINT: "les points de contrôle", DOCUMENT_REQUIREMENT: "les pièces à fournir" };
const START = { PARTITION_DRY: { "DZ-CL-001": "PARTITION", "DZ-CL-002": "DRYWALL" }, PARTITION_MAS: { "DZ-CL-001": "PARTITION", "DZ-CL-002": "MASONRY" }, WALL_LINING: { "DZ-CL-001": "LINING" }, ENCLOSURE: { "DZ-CL-001": "ENCLOSURE" }, INTERNAL_INSULATION: { "DZ-CL-001": "INSULATION" } };

export const startAnswers = (work) => (work.family === "DRYWALL_PARTITION" ? START.PARTITION_DRY : work.family === "MASONRY_PARTITION" ? START.PARTITION_MAS : START[work.family]) || {};

/** DZ-03C : questionnaire d'un ouvrage. Les questions affichées viennent du moteur d'applicabilité ; rien n'est enregistré (aperçu de configuration). */
export default function DzQuestionnaire({ work }) {
  const [spec, setSpec] = useState(null);
  const [answers, setAnswers] = useState(() => startAnswers(work));
  const [result, setResult] = useState(null);
  const [why, setWhy] = useState("");
  useEffect(() => { apiFetch("/packs/dz/partitions/questionnaire").then(setSpec).catch(() => {}); }, []);
  useEffect(() => { setAnswers(startAnswers(work)); }, [work.id]);
  useEffect(() => { let alive = true; apiFetch("/packs/dz/partitions/evaluate", { method: "POST", body: JSON.stringify({ answers }) }).then((r) => alive && setResult(r)).catch(() => {}); return () => { alive = false; }; }, [answers]);
  const states = useMemo(() => Object.fromEntries((result?.states || []).map((s) => [s.id, s])), [result]);
  if (!spec || !result) return <p className="muted">Chargement du questionnaire…</p>;
  const set = (id, value) => setAnswers((a) => { const next = { ...a }; if (value === "" || value == null) delete next[id]; else next[id] = value; return next; });
  const visible = spec.questions.filter((q) => states[q.id] && states[q.id].state !== "HIDDEN" && q.id !== "DZ-CL-001");
  return <div className="dz-q" data-dz-questionnaire>
    <h5>Configurer cet ouvrage</h5>
    {spec.steps.filter((s) => s.id !== "VALIDATION").map((step) => {
      const list = visible.filter((q) => q.step === step.id);
      if (!list.length) return null;
      return <fieldset key={step.id} data-dz-step={step.id}><legend>{step.label}</legend>
        {list.map((q) => <div key={q.id} className="dz-q-row" data-dz-question={q.id} data-state={states[q.id].state}>
          <label htmlFor={`dzq-${q.id}`}>{q.label}</label>
          {q.kind === "choice" && <select id={`dzq-${q.id}`} value={answers[q.id] ?? ""} onChange={(e) => set(q.id, e.target.value)}>
            <option value="">{states[q.id].state === "AUTO_PROPOSED" ? states[q.id].proposed_answer.label : "Non renseigné"}</option>
            {q.options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select>}
          {q.kind === "number" && <span><input id={`dzq-${q.id}`} type="number" min="0" step="any" value={answers[q.id] ?? ""} onChange={(e) => set(q.id, e.target.value === "" ? "" : Number(e.target.value))} /> {q.unit}</span>}
          {q.kind === "text" && <input id={`dzq-${q.id}`} type="text" value={answers[q.id] ?? ""} onChange={(e) => set(q.id, e.target.value)} />}
          {q.kind === "location" && <input id={`dzq-${q.id}`} type="text" placeholder="Bâtiment, niveau, zone, local" value={answers[q.id] ?? ""} onChange={(e) => set(q.id, e.target.value)} />}
          <button type="button" className="dz-q-why" aria-expanded={why === q.id} onClick={() => setWhy(why === q.id ? "" : q.id)}>Pourquoi cette question ?</button>
          {why === q.id && <small className="muted" data-dz-why>Cette réponse peut modifier : {[...new Set(q.impacts.map((i) => impactLabel[i.type] || i.type))].join(", ")}.</small>}
        </div>)}
      </fieldset>;
    })}
    <section className="dz-q-summary" data-dz-summary aria-live="polite">
      <h5>Résumé</h5>
      <p><b data-dz-status={result.status}>{STATUS[result.status]}</b> · {result.progress.answered} question{result.progress.answered > 1 ? "s" : ""} renseignée{result.progress.answered > 1 ? "s" : ""} sur {result.progress.visible}</p>
      {result.conflicts.map((c) => <p key={c.id} className="dz-q-warn" role="alert">⚠ {c.label}</p>)}
      {result.missing_required.length > 0 && <p className="dz-q-warn">⚠ À renseigner : {result.missing_required.map((id) => spec.questions.find((q) => q.id === id)?.label).join(" · ")}</p>}
      {result.requirements.length > 0 && <p data-dz-proposed>Exigences proposées par Calepin (à valider) : {result.requirements.map((r) => r.requirement).join(", ")}</p>}
      {result.interfaces.length > 0 && <p data-dz-interfaces>Interfaces détectées : {result.interfaces.map((i) => i.target_lot).join(", ")}</p>}
      {result.control_points.length > 0 && <ul>{result.control_points.map((c, i) => <li key={i}>Point de contrôle proposé : {c.label}</li>)}</ul>}
      <small className="muted">Calepin propose, le MOE valide. Ces réponses ne sont pas encore enregistrées dans le projet.</small>
    </section>
    <DzDeliverables work={work} answers={answers} />
  </div>;
}

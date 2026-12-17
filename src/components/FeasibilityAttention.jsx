import { FeasibilityInputs } from "./FeasibilityInputs";
import { useEffect, useState } from "react";
import { apiFetch } from "../api/client";

/** FEAS-IMPACT-MODULES-001 / FEAS-MODULES-USE-001 : points et informations de la faisabilité que l'agence a choisi d'adresser à ce module (CCTP, DPGF ou Planning).
 *  La carte ne modifie jamais la faisabilité. Dans le Planning et la DPGF, un bouton explicite reprend un point (activité du planning, ligne libre de la DPGF) : rien n'est créé sans clic. */
const MODULE_OF = { cctp: "CCTP", estimate: "DPGF", planning: "PLANNING" };
const STATUS_TEXT = { AVAILABLE: "Résolu", TO_DO: "À faire", TO_ORDER: "À commander", ORDERED: "Commandé", IN_PROGRESS: "En cours", BLOCKED: "Bloqué", NOT_REQUIRED: "Non nécessaire" };

export function FeasibilityAttention({ projectId, active, onOpenFeasibility, onAdd, addLabel = "Ajouter", addInfo = false }) {
  const module = MODULE_OF[active];
  const [items, setItems] = useState([]), [added, setAdded] = useState({}), [busy, setBusy] = useState(""), [error, setError] = useState(""), [tick, setTick] = useState(0);
  useEffect(() => {
    if (!module || !projectId) { setItems([]); return undefined; }
    let alive = true;
    apiFetch(`/feasibility-fields/attention?cctp_id=${projectId}&module=${module}`).then((result) => alive && setItems(result.items || [])).catch(() => alive && setItems([]));
    return () => { alive = false; };
  }, [projectId, module, tick]);
  if (!module || !projectId) return null;
  const inputs = <FeasibilityInputs key={projectId + module} projectId={projectId} destination={module.toLowerCase()} />;
  if (!items.length) return inputs;
  const open = items.filter((item) => !item.info && item.status !== "AVAILABLE").length;
  const add = async (item) => {
    setBusy(item.id); setError("");
    try { await onAdd(item); setAdded((current) => ({ ...current, [item.id]: true })); setTick((n) => n + 1); }
    catch (reason) { setError(reason?.detail?.message || reason?.message || "Ajout impossible."); } finally { setBusy(""); }
  };
  return <>{inputs}<details className="feas-attention" data-feasibility-attention={module} open={Boolean(onAdd) && open > 0} style={{ border: "1px solid #cfe0d5", background: "#f4f9f5", borderRadius: 10, padding: "8px 12px", margin: "8px 0" }}>
    <summary><b>Points de la faisabilité à prendre en compte</b> <small className="muted">· {items.length} élément{items.length > 1 ? "s" : ""}{open ? ` dont ${open} à traiter` : ""}</small></summary>
    <ul style={{ margin: "6px 0 0", paddingLeft: 18, display: "grid", gap: 6 }}>{items.map((item) => <li key={item.id} data-feasibility-attention-item={item.id}>
      <b>{item.label}</b> <small className="muted">· {item.info ? "Information retenue" : STATUS_TEXT[item.status] || item.status}</small>
      {item.summary && <div style={{ fontSize: 13 }}>{item.summary}</div>}
      {onAdd && (addInfo || !item.info) && (item.done || added[item.id]
        ? <small data-feasibility-attention-done className="muted" style={{ display: "block" }}>✓ Déjà repris dans ce module</small>
        : <button type="button" className="secondary" data-feasibility-attention-add={item.id} disabled={busy === item.id} onClick={() => add(item)} style={{ marginTop: 4 }}>{addLabel}</button>)}</li>)}</ul>
    {error && <div className="err" role="alert" data-feasibility-attention-error>{error}</div>}
    {onOpenFeasibility && <button type="button" className="link-button" data-feasibility-attention-open onClick={onOpenFeasibility}>Voir dans la faisabilité</button>}
  </details></>;
}

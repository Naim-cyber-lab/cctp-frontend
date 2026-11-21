import { useEffect, useState } from "react";
import { apiFetch } from "../api/client";

/** FEAS-IMPACT-MODULES-001 : points et informations de la faisabilité que l'agence a choisi d'adresser à ce module (CCTP, DPGF ou Planning).
 *  Lecture seule : ce module ne modifie jamais la faisabilité ; « Voir dans la faisabilité » ramène à la source. */
const MODULE_OF = { cctp: "CCTP", estimate: "DPGF", planning: "PLANNING" };
const STATUS_TEXT = { AVAILABLE: "Résolu", TO_DO: "À faire", TO_ORDER: "À commander", ORDERED: "Commandé", IN_PROGRESS: "En cours", BLOCKED: "Bloqué", NOT_REQUIRED: "Non nécessaire" };

export function FeasibilityAttention({ projectId, active, onOpenFeasibility }) {
  const module = MODULE_OF[active];
  const [items, setItems] = useState([]);
  useEffect(() => {
    if (!module || !projectId) { setItems([]); return undefined; }
    let alive = true;
    apiFetch(`/feasibility-fields/attention?cctp_id=${projectId}&module=${module}`).then((result) => alive && setItems(result.items || [])).catch(() => alive && setItems([]));
    return () => { alive = false; };
  }, [projectId, module]);
  if (!module || !items.length) return null;
  const open = items.filter((item) => !item.info && item.status !== "AVAILABLE").length;
  return <details className="feas-attention" data-feasibility-attention={module} style={{ border: "1px solid #cfe0d5", background: "#f4f9f5", borderRadius: 10, padding: "8px 12px", margin: "8px 0" }}>
    <summary><b>Points de la faisabilité à prendre en compte</b> <small className="muted">· {items.length} élément{items.length > 1 ? "s" : ""}{open ? ` dont ${open} à traiter` : ""}</small></summary>
    <ul style={{ margin: "6px 0 0", paddingLeft: 18, display: "grid", gap: 6 }}>{items.map((item) => <li key={item.id} data-feasibility-attention-item={item.id}>
      <b>{item.label}</b> <small className="muted">· {item.info ? "Information retenue" : STATUS_TEXT[item.status] || item.status}</small>
      {item.summary && <div style={{ fontSize: 13 }}>{item.summary}</div>}</li>)}</ul>
    {onOpenFeasibility && <button type="button" className="link-button" data-feasibility-attention-open onClick={onOpenFeasibility}>Voir dans la faisabilité</button>}
  </details>;
}

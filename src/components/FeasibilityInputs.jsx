import { useEffect, useState } from "react";
import { apiFetch } from "../api/client";

export function FeasibilityInputs({ projectId, destination }) {
  const [rows, setRows] = useState([]);
  useEffect(() => {
    let active = true;
    apiFetch(`/cctps/${projectId}/feasibility/module-inputs`)
      .then(data => { if (active) setRows(data[destination] || []); })
      .catch(error => { if (active) console.warn("Cadrage indisponible", error.message); });
    return () => { active = false; };
  }, [projectId, destination]);
  if (!rows.length) return null;
  return <details data-feasibility-inputs={destination} style={{ margin: "12px auto", width: "min(94%, 1080px)", scrollMarginTop: 180, color: "#21493e" }}>
    <summary style={{ cursor: "pointer", fontWeight: 600 }}>Faisabilité · {rows.length} élément{rows.length > 1 ? "s" : ""} à examiner</summary>
    <dl>{rows.map(row => <div key={row.id} data-input-field={row.fieldKey} style={{ padding: "10px 0", borderBottom: "1px solid #dfe7df", overflowWrap: "anywhere" }}>
      <dt><small>{row.kind}</small> · {row.label}</dt>
      <dd style={{ margin: 0, fontWeight: 600 }}>{row.value}</dd>
    </div>)}</dl>
  </details>;
}

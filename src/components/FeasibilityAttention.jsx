import { useEffect, useState } from "react";
import { apiFetch } from "../api/client";
import { openTarget } from "../utils/openDeliverable";

/** FEAS-IMPACT-MODULES-001 / FEAS-MODULES-USE-001 : points et informations de la faisabilité que l'agence a choisi d'adresser à ce module (CCTP, DPGF ou Planning).
 *  La carte ne modifie jamais la faisabilité. Dans le Planning et la DPGF, un bouton explicite reprend un point (activité du planning, ligne libre de la DPGF) : rien n'est créé sans clic. */
const MODULE_OF = { cctp: "CCTP", estimate: "DPGF", planning: "PLANNING" };
const STATUS_TEXT = { AVAILABLE: "Traité", TO_DO: "À faire", TO_ORDER: "À commander", ORDERED: "Prévu", IN_PROGRESS: "Prévu", BLOCKED: "Bloqué", NOT_REQUIRED: "Non nécessaire" };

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
  const inputs = <QuestionProposals key={projectId+active} {...{projectId,active,onAdd,addLabel}}/>;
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
      {!item.info && onOpenFeasibility !== false && <button type="button" className="link-button" data-feasibility-attention-goto={item.id} onClick={() => openTarget({ module: "issues", id: item.id })} style={{ marginLeft: 6 }}>Voir le point</button>}
      {item.summary && <div style={{ fontSize: 13 }}>{item.summary}</div>}
      {onAdd && (addInfo || !item.info) && (item.done || added[item.id]
        ? <small data-feasibility-attention-done className="muted" style={{ display: "block" }}>✓ Déjà repris dans ce module</small>
        : <button type="button" className="secondary" data-feasibility-attention-add={item.id} disabled={busy === item.id} onClick={() => add(item)} style={{ marginTop: 4 }}>{addLabel}</button>)}</li>)}</ul>
    {error && <div className="err" role="alert" data-feasibility-attention-error>{error}</div>}
    {onOpenFeasibility && <button type="button" className="link-button" data-feasibility-attention-open onClick={onOpenFeasibility}>Voir dans la faisabilité</button>}
  </details></>;
}

function QuestionProposals({projectId,active,onAdd,addLabel}){
  const [rows,setRows]=useState([]),[pending,setPending]=useState(false);
  const [added,setAdded]=useState([]),[error,setError]=useState("");
  useEffect(()=>{
    let generation=0;
    const load=()=>{
      const n=++generation;
      apiFetch("/cctps/"+projectId+"/question-impacts").then(r=>{
        if(n!==generation)return;
        const names=active==="estimate"?["dpgf"]:active==="planning"?["planning","control","interfaces"]:["cctp"];
        setRows((r.customImpacts||[]).filter(item=>names.includes(item.module)));
      }).catch(()=>{if(n===generation)setRows([])});
    };
    load();
    window.addEventListener("calepin:impact-changed",load);
    return ()=>{generation++;window.removeEventListener("calepin:impact-changed",load)};
  },[projectId,active]);
  if(!rows.length)return null;
  const apply=async item=>{
    setPending(true);setError("");
    try{
      await onAdd({...item,label:item.effect,summary:item.targetLabel,questionRule:true});
      setAdded(old=>[...old,item.id]);
    }catch(e){setError(e.message||"Ajout impossible.")}
    finally{setPending(false)}
  };
  return <details className="qe-form" data-question-proposals>
    <summary>Propositions du questionnaire ({rows.length})</summary>
    {rows.map(item=><div key={item.id}>
      <p><b>{item.targetLabel}</b> · {item.effect} <small>({item.scope==="agency"?"Agence":"Projet"})</small></p>
      {added.includes(item.id)?<small>Ajouté</small>:onAdd && <button className="secondary" type="button" disabled={pending} onClick={()=>apply(item)}>{addLabel}</button>}
    </div>)}
    {error && <span role="alert">{error}</span>}
  </details>
}

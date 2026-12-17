import { useEffect, useRef, useState } from "react";
import { apiFetch } from "../api/client";

/** 1027/1029 — « Impact métier » d'un champ du Cadrage.
 *  1029 : une SEULE source pour les onglets Impact métier et Règles : /cctps/{id}/feasibility/field-consequences/{champ},
 *  qui fait tourner le vrai moteur sur une copie du projet (valeur actuelle vs valeur testée). Rien n'est enregistré.
 *  Sans projet (Bibliothèque), on retombe sur la déclaration du référentiel, présentée comme telle. */
const UNKNOWN = "Non connu à ce stade";
const label = (code) => ({ TRUE: "Oui", FALSE: "Non", UNKNOWN }[code] || code);
export const STATUS = {
  APPLIED: ["Appliqué", "#2f6b4f", "#e8f3ec"], SIMULATED: ["Déclenché dans la simulation", "#1f5c99", "#e8f0fa"], REMOVED_IN_SIMULATION: ["Retiré dans la simulation", "#8a4b0f", "#fbf0e4"],
  CONDITIONAL: ["Conditionnel", "#6b5a12", "#f7f3e1"], NOT_TRIGGERED: ["Non déclenché", "#5e655c", "#f1f3f0"], TO_IMPLEMENT: ["À implémenter", "#8a2d2d", "#fbeaea"], NO_DIRECT: ["Aucun impact direct", "#5e655c", "#f1f3f0"],
};
export const StatusBadge = ({ status }) => { const [text, color, bg] = STATUS[status] || [status, "#5e655c", "#f1f3f0"]; return <span data-feas-status={status} style={{ fontSize: 11, fontWeight: 600, color, background: bg, borderRadius: 999, padding: "1px 8px", whiteSpace: "nowrap" }}>{text}</span>; };
const fmt = (n) => (n === null || n === undefined ? "—" : Number(n).toLocaleString("fr-FR", { maximumFractionDigits: 2 }));
const eur = (n) => (n === null || n === undefined ? "non calculable" : `${Number(n).toLocaleString("fr-FR", { maximumFractionDigits: 0 })} €`);
export const goto = (view, selector, onClose) => { onClose?.(); setTimeout(() => window.dispatchEvent(new CustomEvent("calepin:feas-goto", { detail: { view, selector } })), 30); };

/** Conséquences réelles (actuel vs simulé). `candidate === null` → valeur actuelle (pré-remplissage). */
export function useFieldConsequences(projectId, fieldKey) {
  const [candidate, setCandidate] = useState(null), [data, setData] = useState(null), [error, setError] = useState(""), [current, setCurrent] = useState(null);
  const seq = useRef(0);
  useEffect(() => {
    if (!projectId) return undefined;
    const n = ++seq.current;
    const query = candidate === null ? "" : `?value=${encodeURIComponent(candidate)}`;
    const timer = setTimeout(() => apiFetch(`/cctps/${projectId}/feasibility/field-consequences/${encodeURIComponent(fieldKey)}${query}`)
      .then((result) => { if (n !== seq.current) return; setData(result); setError(""); if (candidate === null) setCurrent(result.info?.current ?? ""); })
      .catch((reason) => { if (n === seq.current) setError(reason?.detail?.message || reason?.detail || reason?.message || "Conséquences indisponibles."); }), candidate === null ? 0 : 300);
    return () => clearTimeout(timer);
  }, [projectId, fieldKey, candidate]);
  const value = candidate === null ? (current === null || current === undefined ? "" : String(current)) : candidate;
  return { data, error, value, setValue: setCandidate, reset: () => setCandidate(null), isCurrent: candidate === null || String(candidate) === String(current ?? "") };
}

function ValueInput({ data, value, onChange, options }) {
  const tri = data.datatype === "tri_state";
  const unit = data.info?.unit;
  const choices = options?.length ? options.map((o) => (typeof o === "string" ? { code: o, label: o } : o)) : tri ? [{ code: "TRUE", label: "Oui" }, { code: "FALSE", label: "Non" }, { code: "UNKNOWN", label: UNKNOWN }] : (data.options || []).map((o) => ({ code: o, label: o }));
  if (choices.length) return <select className="ds-input" data-feas-impact-value aria-label="Valeur testée" value={value} onChange={(e) => onChange(e.target.value)} style={{ width: "100%" }}><option value="">— Non renseigné —</option>{choices.map((o) => <option key={o.code} value={o.code}>{o.label}</option>)}</select>;
  return <div className="ds-input-affix" style={{ display: "flex", alignItems: "stretch", border: "1px solid #cfd6cc", borderRadius: 8, overflow: "hidden", background: "#fff" }}>
    <input data-feas-impact-value aria-label="Valeur testée" inputMode={unit ? "decimal" : undefined} placeholder={unit ? "Laisser vide si inconnu" : ""} value={value} onChange={(e) => onChange(e.target.value)} style={{ flex: 1, minWidth: 0, border: 0, padding: "6px 8px", outline: "none" }} />
    {unit && <span data-feas-impact-unit style={{ padding: "6px 10px", background: "#f1f3f0", color: "#4b5249", borderLeft: "1px solid #cfd6cc" }}>{unit}</span>}</div>;
}

const Section = ({ title, module, status, children }) => <section data-feas-impact-module={module} data-feas-module-status={status} style={{ borderLeft: `3px solid ${status === "APPLIED" ? "#2f6b4f" : status === "SIMULATED" ? "#1f5c99" : "#d6dbd4"}`, padding: "2px 0 2px 10px", display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 4, minWidth: 0 }}>
  <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}><b>{title}</b>{status && <StatusBadge status={status} />}</div>{children}</section>;
const card = { border: "1px solid #eef0ec", borderRadius: 8, padding: "6px 8px", display: "grid", gap: 2, minWidth: 0, overflowWrap: "anywhere" };

export function FeasibilityImpactPanel({ fieldKey, code = "", projectId, options, consequences, onClose }) {
  if (!projectId) return <DeclaredImpact fieldKey={fieldKey} code={code} />;
  const { data, error, value, setValue, reset, isCurrent } = consequences;
  if (error) return <p className="err" role="alert" data-feas-impact-metier data-feas-impact-missing>{String(error)}</p>;
  if (!data) return <p className="muted" data-feas-impact-metier>Chargement de l’impact…</p>;
  const mod = Object.fromEntries((data.modules || []).map((m) => [m.module, m]));
  const info = data.info || {};
  return <div data-feas-impact-metier data-feas-impact-source="engine" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 10, minWidth: 0 }}>
    <section data-feas-impact-simulation style={{ border: "1px solid #dfe6df", borderRadius: 10, padding: 10, background: "#f8faf7", display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 6, minWidth: 0 }}>
      <b>Simuler une valeur</b>
      {data.simulable ? <><div style={{ display: "flex", gap: 6, alignItems: "center" }}><div style={{ flex: 1, minWidth: 0 }}><ValueInput data={data} value={value} onChange={setValue} options={options} /></div>
        <button type="button" className="secondary" data-feas-impact-reset disabled={isCurrent} title="Revenir à la valeur enregistrée du projet" onClick={reset}>Réinitialiser</button></div>
        <small className="muted" data-feas-impact-note>Simulation immédiate : rien n’est enregistré, le projet n’est pas modifié.</small></>
        : <small className="muted">Ce champ ne se simule pas ici : les conséquences affichées sont celles de la valeur enregistrée.</small>}
    </section>
    <Section title="Information projet" module="project_context" status={info.changed ? "SIMULATED" : "APPLIED"}>
      <div style={card} data-feas-impact-info><span>{info.label}</span>
        <small>Valeur actuelle : <b data-feas-impact-current>{info.currentText || "non renseignée"}</b> · Valeur simulée : <b data-feas-impact-simulated>{info.simulatedText || "non renseignée"}</b></small>
        <button type="button" className="link-button" style={{ justifySelf: "start" }} onClick={() => goto("cadrage", `[data-feas-field-key-anchor="${fieldKey}"]`, onClose)}>Voir l’information</button></div></Section>
    <Section title="Points à traiter" module="issues" status={mod.issues?.status}>
      {data.points.length ? data.points.map((p) => <div key={`${p.id}-${p.label}`} style={card} data-feas-impact-point={p.change}><span>{p.label} <StatusBadge status={p.status} /></span>
        {p.condition && <small><b>Condition :</b> {p.condition}</small>}{p.action && <small><b>Action attendue :</b> {p.action}</small>}
        <small className="muted">{({ CREATED: "Serait créé", REOPENED: "Serait rouvert", RESOLVED: "Serait résolu", UNCHANGED: "Présent dans le projet" })[p.change]}</small></div>)
        : <p className="muted" style={{ margin: 0 }} data-feas-impact-empty="issues">{mod.issues?.status === "TO_IMPLEMENT" ? mod.issues.text : "Aucun point à traiter créé, modifié ou résolu par cette valeur."}</p>}</Section>
    <Section title="Estimation" module="estimate" status={mod.estimate?.status}>
      {data.estimate.length ? data.estimate.map((c) => <div key={c.componentId} style={card} data-feas-impact-component={c.componentId}><span>{c.label} <StatusBadge status={c.status} /></span>
        {c.basis && <small><b>Base de calcul :</b> {c.basis}</small>}
        <small data-feas-impact-quantity><b>Quantité :</b> {fmt(c.quantityBefore)} → {fmt(c.quantityAfter)} {c.unit || ""}</small>
        <small data-feas-impact-amount><b>Montant :</b> {eur(c.amountBefore)} → {eur(c.amountAfter)}</small>
        <small className="muted"><b>Prix unitaire :</b> {c.priceSource}</small></div>)
        : <p className="muted" style={{ margin: 0 }} data-feas-impact-empty="estimate">{fieldKey.startsWith("area_") ? "Aucun poste d’estimation ne dépend actuellement de cette surface." : "Aucun poste d’estimation ne dépend actuellement de cette valeur."}{mod.estimate?.status === "CONDITIONAL" ? " Une règle de quantité existe (onglet Règles) : elle s’appliquera si le poste concerné est ajouté au chiffrage." : ""}</p>}</Section>
    <Section title="Notice" module="notice" status={mod.notice?.status}>
      {data.notice.length ? data.notice.map((n) => <div key={n.sectionId} style={card} data-feas-impact-notice={n.sectionId}><span><b>{n.position}</b> <StatusBadge status={n.status} /></span>
        <small className="muted">Liaison rédactionnelle directe : ce passage de la Notice change avec la valeur du champ.</small>
        {n.currentText.length > 0 && <blockquote data-feas-impact-notice-text style={{ margin: 0, padding: "4px 8px", borderLeft: "3px solid #cfd6cc", background: "#fafbf9" }}>{n.currentText.map((t, i) => <div key={i}>{t}</div>)}</blockquote>}
        {n.changed && <blockquote data-feas-impact-notice-simulated style={{ margin: 0, padding: "4px 8px", borderLeft: "3px solid #1f5c99", background: "#f3f7fc" }}><small className="muted">Avec la valeur simulée :</small>{n.simulatedText.length ? n.simulatedText.map((t, i) => <div key={i}>{t}</div>) : <div className="muted">(la ligne disparaît)</div>}</blockquote>}
        <button type="button" className="link-button" data-feas-impact-notice-link style={{ justifySelf: "start" }} onClick={() => goto("notice", `[data-canon-notice-section="${n.sectionId}"]`, onClose)}>Voir dans la Notice</button></div>)
        : <p className="muted" style={{ margin: 0 }} data-feas-impact-empty="notice">{mod.notice?.text || "Aucun bloc de la Notice ne dépend de ce champ."}</p>}</Section>
    {["cctp", "dpgf", "planning"].map((name) => mod[name] && <Section key={name} title={mod[name].title} module={name} status={mod[name].status}><p className="muted" style={{ margin: 0 }}>{mod[name].status === "NO_DIRECT" ? "Aucun impact direct." : mod[name].status === "TO_IMPLEMENT" ? `${mod[name].text} (Déclaré : ${mod[name].declaredEffect})` : mod[name].status === "APPLIED" ? "Périmètre CCTP proposé pour cette famille de travaux." : mod[name].statusText}</p></Section>)}
  </div>;
}

/** Hors projet (Bibliothèque) : la déclaration du référentiel, explicitement présentée comme une déclaration — jamais « Appliqué ». */
function DeclaredImpact({ fieldKey, code }) {
  const [data, setData] = useState(null), [missing, setMissing] = useState(false);
  useEffect(() => { let alive = true; apiFetch(`/feasibility-impact/${encodeURIComponent(fieldKey)}${code ? `?value=${encodeURIComponent(code)}` : ""}`).then((r) => alive && setData(r)).catch(() => alive && setMissing(true)); return () => { alive = false; }; }, [fieldKey, code]);
  if (missing) return <p className="muted" data-feas-impact-metier data-feas-impact-missing>Aucun contrat d’impact n’est encore défini pour ce champ.</p>;
  if (!data) return <p className="muted">Chargement de l’impact…</p>;
  return <div data-feas-impact-metier data-feas-impact-source="contract" style={{ display: "grid", gap: 8 }}><small className="muted">Hors projet : voici ce que le référentiel déclare. Ouvrez un projet pour voir les conséquences réelles.</small>
    {data.modules.map((item) => <section key={item.module} data-feas-impact-module={item.module} style={{ borderLeft: "3px solid #d6dbd4", padding: "2px 0 2px 10px" }}><b>{item.title}</b><p style={{ margin: "2px 0 0" }} className="muted">{item.declared ? `Déclaré : ${item.effect}` : "Aucun impact direct."}</p></section>)}
    {label(code) && null}</div>;
}

import { useEffect, useRef, useState } from "react";
import { DocumentOrigin } from "./DocumentOrigin";
import { apiFetch } from "../api/client";
import { Changes, count } from "./Differences";
import { openDeliverable } from "../utils/openDeliverable";
import { cadrageValue, useCadrageLive } from "../utils/cadrageLive";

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

/** Conséquences réelles d'un champ. `base` = valeur actuelle, `data` = valeur testée (identique à `base` quand on ne teste rien). La valeur affichée suit le cadrage ouvert (1044). */
export function useFieldConsequences(projectId, fieldKey) {
  const live = useCadrageLive(projectId), savedCount = live?.savedCount || 0;
  const [candidate, setCandidate] = useState(null), [base, setBase] = useState(null), [test, setTest] = useState(null), [error, setError] = useState(""), [loading, setLoading] = useState(false);
  const seq = useRef(0), url = `/cctps/${projectId}/feasibility/field-consequences/${encodeURIComponent(fieldKey)}`;
  const fail = (reason) => setError(reason?.detail?.message || reason?.detail || reason?.message || "Conséquences indisponibles.");
  useEffect(() => {
    if (!projectId) return undefined;
    let alive = true; setLoading(true);
    apiFetch(url).then((result) => { if (alive) { setBase(result); setError(""); } }).catch((e) => alive && fail(e)).finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [url, savedCount]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!projectId || candidate === null) { setTest(null); return undefined; }
    const n = ++seq.current;
    const timer = setTimeout(() => apiFetch(`${url}?value=${encodeURIComponent(candidate)}`).then((result) => { if (n === seq.current) { setTest({ value: candidate, result }); setError(""); } }).catch((e) => n === seq.current && fail(e)), 300);
    return () => { seq.current += 1; clearTimeout(timer); };
  }, [url, candidate, savedCount]); // eslint-disable-line react-hooks/exhaustive-deps
  const stored = base?.info?.current ?? "", onScreen = cadrageValue(live, base?.info?.path), current = onScreen === undefined ? stored : onScreen ?? "";
  const pending = Boolean(base) && String(current) !== String(stored);
  const value = candidate === null ? String(current) : candidate;
  return { url, data: test?.result || base, base, error, loading, value, current, pending, saveFailed: pending && Boolean(live?.failed), setValue: setCandidate, reset: () => setCandidate(null), isCurrent: candidate === null || String(candidate) === String(current), settled: test?.value === candidate };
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

const span = (text) => (text || []).join(" ");
/** Différences entre la valeur actuelle et la valeur testée, tirées des résultats du moteur. `only` = "now" : ce que la valeur actuelle produit. */
export function fieldChanges(data, only) {
  const now = only === "now", out = { issues: [], estimate: [], notice: [] };
  for (const p of data.points) {
    const nature = now ? (p.status === "SIMULATED" ? null : "ADDED") : { CREATED: "ADDED", REOPENED: "ADDED", RESOLVED: "REMOVED" }[p.change];
    if (nature) out.issues.push({ nature, summary: p.label, where: p.condition ? `Condition : ${p.condition}` : "", detail: p.action ? `Action attendue : ${p.action}` : null, id: p.id });
  }
  for (const c of data.estimate) {
    const base = { title: c.label, summary: c.label, where: [c.scenario, c.basis].filter(Boolean).join(" · "), id: c.componentId };
    const shown = (q, a) => `${fmt(q)} ${c.unit || ""} · ${eur(a)}`;
    if (now) { if (!["SIMULATED", "NOT_TRIGGERED"].includes(c.status)) out.estimate.push({ ...base, nature: "ADDED", detail: c.unit ? `Quantité ${fmt(c.quantityBefore)} ${c.unit} · montant ${eur(c.amountBefore)} · prix : ${c.priceSource}` : null }); }
    else if (c.status === "SIMULATED") out.estimate.push({ ...base, nature: "ADDED", detail: shown(c.quantityAfter, c.amountAfter) });
    else if (c.status === "REMOVED_IN_SIMULATION") out.estimate.push({ ...base, nature: "REMOVED" });
    else if (c.quantityBefore !== c.quantityAfter || c.amountBefore !== c.amountAfter) out.estimate.push({ ...base, nature: "MODIFIED", field: "Quantité et montant", before: shown(c.quantityBefore, c.amountBefore), after: shown(c.quantityAfter, c.amountAfter) });
  }
  for (const n of data.notice) {
    const base = { title: n.position, where: n.position, id: n.sectionId };
    if (now) { for (const t of n.currentText) out.notice.push({ ...base, nature: "ADDED", summary: t }); continue; }
    if (!n.changed) continue;
    const gone = n.currentText.filter((t) => !n.simulatedText.includes(t)), added = n.simulatedText.filter((t) => !n.currentText.includes(t));
    if (gone.length && added.length) out.notice.push({ ...base, nature: "MODIFIED", summary: n.position, before: span(gone), after: span(added) });
    else { for (const t of added) out.notice.push({ ...base, nature: "ADDED", summary: t }); for (const t of gone) out.notice.push({ ...base, nature: "REMOVED", summary: t }); }
  }
  return ["issues", "estimate", "notice"].map((module) => ({ module, title: { issues: "Points à traiter", estimate: "Estimation", notice: "Notice" }[module], changes: out[module] }));
}
const choicesOf = (data, options) => (options?.length ? options.map((o) => (typeof o === "string" ? { code: o, label: o } : o)) : data.datatype === "tri_state" ? ["TRUE", "FALSE", "UNKNOWN"].map((code) => ({ code, label: label(code) })) : (data.options || []).map((o) => ({ code: o, label: o })));

/** Comparaison des réponses d'un champ fermé, chacune contre la valeur actuelle. */
function CompareValues({ consequences, choices }) {
  const [picked, setPicked] = useState(() => choices.slice(0, 3).map((o) => o.code)), [results, setResults] = useState({});
  useEffect(() => { let alive = true; for (const code of picked) if (!results[code]) apiFetch(`${consequences.url}?value=${encodeURIComponent(code)}`).then((r) => alive && setResults((all) => ({ ...all, [code]: r }))).catch(() => alive && setResults((all) => ({ ...all, [code]: "error" }))); return () => { alive = false; }; }, [picked]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="qd-compare" data-feas-compare-table>
    {choices.length > 3 && <div className="qe-pills" role="group" aria-label="Réponses à comparer">{choices.map((o) => <button type="button" key={o.code} className="qe-pill sm" aria-pressed={picked.includes(o.code)} onClick={() => setPicked((p) => (p.includes(o.code) ? p.filter((x) => x !== o.code) : [...p, o.code]))}>{o.label}</button>)}</div>}
    {choices.filter((o) => picked.includes(o.code)).map((o) => { const r = results[o.code], mods = r && r !== "error" ? fieldChanges(r).filter((m) => m.changes.length) : [];
      return <article key={o.code} className="qd-answer" data-feas-compare-answer={o.code}><h5>{o.label}{String(consequences.current) === o.code && <small> · réponse actuelle</small>}</h5>
        {!r ? <p className="qd-none">Calcul…</p> : r === "error" ? <p className="qd-none" role="alert">Calcul impossible.</p> : !mods.length ? <p className="qd-none">Rien ne change par rapport à la réponse actuelle.</p>
          : mods.map((m) => <div key={m.module}><b>{m.title}</b> <small className="muted">{count(m.changes)}</small><Changes changes={m.changes} module={m.module} /></div>)}</article>; })}</div>;
}

export function FeasibilityImpactPanel({ fieldKey, code = "", projectId, options, consequences, onClose, fromField = false }) {
  const [testing, setTesting] = useState(false), [comparing, setComparing] = useState(false);
  if (!projectId) return <DeclaredImpact fieldKey={fieldKey} code={code} />;
  const { data, base, error, loading, value, setValue, reset, isCurrent, settled, current, pending, saveFailed } = consequences;
  if (error && !base) return <p className="err" role="alert" data-feas-impact-metier data-feas-impact-missing>{String(error)}</p>;
  if (!base) return <p className="muted" data-feas-impact-metier>Chargement de l’impact…</p>;
  const mod = Object.fromEntries((base.modules || []).map((m) => [m.module, m])), info = base.info || {}, choices = choicesOf(base, options);
  const text = (v) => (v === null || v === undefined || v === "" ? "" : choices.find((o) => o.code === String(v))?.label || (label(String(v)) + (info.unit ? ` ${info.unit}` : "")));
  const link = (module, change) => (change.nature === "REMOVED" ? null : openDeliverable(module, { id: change.id }, onClose));
  const now = fieldChanges(base, "now"), changed = isCurrent || !settled ? [] : fieldChanges(data).filter((m) => m.changes.length);
  // une règle s'applique mais n'a rien pu produire (par exemple aucun scénario d'estimation) : on dit ce qu'elle prévoit
  const planned = (m) => (base.rules || []).filter((r) => r.status === "APPLIED" && (r.destination || []).some((d) => d === m.title)).map((r) => r.then.replace(/\.+$/, ""));
  const empty = (m) => (m.module === "estimate" && planned(m).length ? `Prévu : ${planned(m).join(" ; ")}. Rien n’est encore chiffré : ces postes apparaîtront dans le premier scénario d’estimation.` : mod[m.module]?.status === "TO_IMPLEMENT" ? mod[m.module].text : mod[m.module]?.status === "CONDITIONAL" && !fieldKey.startsWith("area_") ? "Aucun effet immédiat avec cette réponse ; une autre valeur, ou le poste concerné, peut en produire un." : m.module === "notice" ? mod.notice?.text || "Aucun bloc de la Notice ne dépend de ce champ." : m.module === "estimate" ? `Aucun poste d’estimation ne dépend actuellement de cette ${fieldKey.startsWith("area_") ? "surface" : "réponse"}.` : "Aucun effet avec cette réponse.");
  return <div data-feas-impact-metier data-feas-impact-source="engine" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 10, minWidth: 0 }}>
    {error && <p className="err" role="alert">{String(error)}</p>}
    <section className="qd-current" data-feas-current data-feas-answer-state={pending ? "unsaved" : current === "" ? "empty" : "saved"}>
      <small className="qd-kicker">Réponse actuelle · {info.label}</small><b data-feas-impact-current>{text(current) || "Non renseignée"}</b>
      {pending ? <small role="status" className="qd-unsaved" data-feas-unsaved>{saveFailed ? "Réponse non enregistrée : l’enregistrement a échoué." : "Réponse pas encore enregistrée."} Les conséquences ci-dessous sont celles de la réponse précédente{info.currentText ? ` (« ${info.currentText} »)` : ""}.</small> : current !== "" && <small className="muted">Enregistrée dans ce projet</small>}
      {fromField ? <DocumentOrigin projectId={projectId} fieldKey={fieldKey} current={text(current)} /> : <button type="button" className="qe-link" style={{ justifySelf: "start" }} onClick={openDeliverable("field", { fieldKey }, onClose).go}>Voir le champ</button>}</section>
    <section className={pending ? "is-stale" : ""} data-feas-now style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 6, minWidth: 0 }}><h4 className="qe-title" style={{ margin: 0 }}>Conséquences{loading && <small className="muted"> · mise à jour…</small>}</h4>
      {now.map((m) => <Section key={m.module} title={m.title} module={m.module} status={mod[m.module]?.status}>{m.changes.length ? <Changes changes={m.changes} module={m.module} link={pending ? null : link} /> : <p className="qd-none" data-feas-impact-empty={m.module}>{empty(m)}</p>}</Section>)}
      {["cctp", "dpgf", "planning"].map((name) => mod[name] && <Section key={name} title={mod[name].title} module={name} status={mod[name].status}><p className="qd-none">{mod[name].status === "NO_DIRECT" ? "Aucun impact direct." : mod[name].status === "TO_IMPLEMENT" ? `${mod[name].text} (Déclaré : ${mod[name].declaredEffect})` : mod[name].text || (mod[name].status === "APPLIED" ? "Périmètre CCTP proposé pour cette famille de travaux." : mod[name].statusText)}</p></Section>)}</section>
    <section className="qd-test" data-feas-impact-simulation>
      {base.simulable ? <><div className="qd-test-open"><button type="button" className="qe-pill" data-feas-test-open aria-expanded={testing} onClick={() => { if (testing) reset(); setTesting(!testing); }}>{testing ? "Fermer le test" : "Tester une autre réponse"}</button>
        {choices.length > 1 && <button type="button" className="qe-pill" data-feas-compare aria-expanded={comparing} onClick={() => setComparing(!comparing)}>{comparing ? "Fermer la comparaison" : "Comparer les réponses"}</button>}</div>
        {testing && <><small className="muted" data-feas-impact-note>Simulation : rien n’est enregistré, le projet n’est pas modifié.</small>
          <ValueInput data={base} value={value} onChange={setValue} options={options} />
          {!isCurrent && <button type="button" className="secondary" data-feas-impact-reset style={{ justifySelf: "start" }} onClick={reset}>Revenir à la réponse actuelle</button>}
          {!isCurrent && !settled && <p className="qd-none" role="status">Calcul de la réponse testée…</p>}
          {!isCurrent && settled && <div data-feas-differences style={{ display: "grid", gap: 8 }}><b>Ce qui change : « {info.currentText || "non renseignée"} » → « <span data-feas-impact-simulated>{text(value) || "non renseignée"}</span> »</b>
            {changed.length ? changed.map((m) => <div key={m.module} data-feas-diff-module={m.module}><b>{m.title}</b> <small className="muted">{count(m.changes)}</small><Changes changes={m.changes} module={m.module} /></div>) : <p className="qd-none" data-feas-no-difference>Rien ne change dans les livrables.</p>}</div>}</>}
        {comparing && <CompareValues key={String(current)} consequences={consequences} choices={choices} />}</>
        : <small className="muted">Ce champ ne se teste pas ici : les conséquences affichées sont celles de la valeur enregistrée.</small>}
    </section>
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

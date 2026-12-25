import { useEffect, useRef, useState } from "react";
import { apiFetch } from "../api/client";
import { openDeliverable } from "../utils/openDeliverable";

// 1042 — différences réelles avant / après, calculées par les moteurs du projet sur des copies. Rien n'est enregistré par cet affichage.
const errorText = (error) => error?.detail?.message || (typeof error?.detail === "string" ? error.detail : "") || error?.message || "Calcul impossible";

/** Charge les différences quand la carte devient visible ; `request` = { url, body? }, `cacheKey` change quand le projet change. */
export function useChanges(request, cacheKey) {
  const ref = useRef(null);
  const [seen, setSeen] = useState(false);
  const [state, setState] = useState({ loading: true, data: null, error: "" });
  useEffect(() => {
    if (!ref.current || seen) return undefined;
    const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) { setSeen(true); io.disconnect(); } }, { rootMargin: "250px" });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [seen]);
  useEffect(() => {
    if (!seen || !request) return undefined;
    let live = true;
    setState((s) => ({ ...s, loading: true, error: "" }));
    const timer = setTimeout(() => {
      apiFetch(request.url, request.body ? { method: "POST", body: JSON.stringify(request.body) } : undefined)
        .then((data) => { if (live) setState({ loading: false, data, error: "" }); })
        .catch((e) => { if (live) setState({ loading: false, data: null, error: errorText(e) }); });
    }, 120);
    return () => { live = false; clearTimeout(timer); };
  }, [seen, cacheKey]); // eslint-disable-line react-hooks/exhaustive-deps
  return [ref, state];
}

/** 1086 : à quoi sert l'information, où elle est enregistrée, et ce qu'elle entraîne — immédiat ou à la génération, réel, conditionnel ou pas encore automatisé. Tout vient des moteurs et des contrats existants. */
export function Utility({ utility }) {
  if (!utility) return null;
  return <div data-fact-utility={utility.kind} style={{ display: "grid", gap: 8 }}>
    {utility.recordedIn && <p className="di-muted" style={{ margin: 0 }} data-utility-recorded>Enregistrée dans : {utility.recordedIn}</p>}
    {["REFERENCE", "UNATTACHED", "NONE"].includes(utility.kind) && <p style={{ margin: 0 }} data-utility-note>{utility.kindText}</p>}
    {utility.consequences.length > 0 && <><b>Conséquences après validation</b>
      <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gap: 6 }}>{utility.consequences.map((c) => <li key={c.module} data-utility-module={c.module} data-utility-kind={c.kind}>
        <span style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}><b>{c.title}</b><em className="di-chip">{c.kindLabel}</em>{c.when && <small className="di-muted">{c.when}</small>}</span>
        <span className="di-muted">{c.text}</span></li>)}</ul></>}
  </div>;
}

const LONG = 260;
/** 1056 : ce qu'est le contrôle, quand, qui, d'où il vient et où le retrouver — rien n'est inventé (responsable « À préciser »). */
function ControlDetail({ control }) {
  const [open, setOpen] = useState(false);
  return <div className="di-control" data-control-nature={control.nature}>
    <p className="di-muted" data-control-purpose>{control.purpose}{control.blocking ? " Point d’arrêt : l’activité attend ce contrôle." : ""}</p>
    <dl className="di-control-facts"><div><dt>Moment</dt><dd data-control-moment>{control.moment}</dd></div><div><dt>Responsable</dt><dd data-control-responsible>{control.responsible || "À préciser"}</dd></div></dl>
    <button type="button" className="link-button" aria-expanded={open} data-control-more onClick={() => setOpen(!open)}>{open ? "Moins de détails" : "Origine et emplacement"}</button>
    {open && <dl className="di-control-facts"><div><dt>Origine</dt><dd data-control-origin>{control.origin}{control.questions?.length ? ` (${control.questions.join(", ")})` : ""}</dd></div>
      {control.domain && <div><dt>Domaine</dt><dd>{control.domain}</dd></div>}<div><dt>Emplacement</dt><dd data-control-place>{control.place}</dd></div></dl>}
  </div>;
}
function Change({ change, applied }) {
  const [full, setFull] = useState(false);
  const long = Math.max((change.before || "").length, (change.after || "").length) > LONG;
  const cut = (text) => (!full && text.length > LONG ? `${text.slice(0, LONG).replace(/\s+\S*$/, "")}…` : text);
  const exists = applied ? change.nature !== "REMOVED" : change.nature !== "ADDED";   // 1047 : avant validation, on n'ouvre que ce qui existe déjà
  // avant validation, un passage modifié se retrouve par son texte actuel
  const link = exists && change.target ? openDeliverable(change.target.module, change.module === "cctp" && !applied ? { ...change.target, text: (change.before || "").split("\n")[0] } : change.target) : null;
  return <li className="di-change" data-change data-change-module={change.module} data-change-nature={change.nature}>
    <div className="di-change-head"><b>{change.deliverable}</b><span>{change.location}</span><em className={`di-nature is-${change.nature.toLowerCase()}`}>{change.natureText}</em>
      {link ? <button type="button" className="link-button" data-change-link={change.target.module} onClick={link.go}>{link.label}</button> : !applied && change.nature === "ADDED" && <span className="di-pending" data-change-pending>Cet élément sera créé après validation.</span>}</div>
    {change.control && <ControlDetail control={change.control} />}
    {change.before && <p className="di-before" data-change-before><small>Actuellement</small>{cut(change.before)}</p>}
    {change.after && <p className="di-after" data-change-after><small>{change.nature === "ADDED" ? "Texte ajouté" : "Après validation"}</small>{cut(change.after)}</p>}
    {long && <button type="button" className="link-button" data-change-full aria-expanded={full} onClick={() => setFull(!full)}>{full ? "Réduire le texte" : "Lire le texte complet"}</button>}
  </li>;
}

export function ChangesList({ state, limit = 2, applied = false }) {
  const [all, setAll] = useState(false);
  if (state.loading) return <p className="di-muted" data-changes-loading>Calcul des modifications…</p>;
  if (state.error) return <p className="di-muted" role="alert">{state.error}</p>;
  // une modification par livrable d'abord : la DPGF et le Planning ne sont pas cachés derrière les passages du CCTP
  const list = state.data?.changes || [], first = list.filter((c, i) => list.findIndex((o) => o.module === c.module) === i);
  const changes = [...first, ...list.filter((c) => !first.includes(c))];
  if (!changes.length) return <p className="di-muted" data-changes-none>{state.data?.message}</p>;
  const shown = all ? changes : changes.slice(0, limit);
  return <>
    <ul className="di-changes" data-changes>{shown.map((c, i) => <Change key={i} change={c} applied={applied} />)}</ul>
    {changes.length > limit && <button type="button" className="link-button" data-changes-more onClick={() => setAll(!all)}>{all ? "Réduire" : `Voir les ${changes.length - limit} autres modifications`}</button>}
    {state.data?.engineAvailable === false && <p className="di-muted">Le moteur de rédaction ne répond pas : les modifications du CCTP ne sont pas affichées.</p>}
  </>;
}

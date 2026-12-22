import { useEffect, useRef, useState } from "react";
import { apiFetch } from "../api/client";

// 1042 — différences réelles avant / après, calculées par les moteurs du projet sur des copies. Rien n'est enregistré par cet affichage.
const DESTINATION = { feasibility: ["feasibility", "Ouvrir la Faisabilité"], cctp: ["cctp", "Ouvrir le CCTP"], dpgf: ["estimate", "Ouvrir la DPGF"], planning: ["planning", "Ouvrir le Planning"], control: ["cctp", "Ouvrir le CCTP"] };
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

const LONG = 260;
function Change({ change, onNavigate, done }) {
  const [full, setFull] = useState(false);
  const long = Math.max((change.before || "").length, (change.after || "").length) > LONG;
  const cut = (text) => (!full && text.length > LONG ? `${text.slice(0, LONG).replace(/\s+\S*$/, "")}…` : text);
  const [view, label] = DESTINATION[change.module] || [];
  return <li className="di-change" data-change data-change-module={change.module} data-change-nature={change.nature}>
    <div className="di-change-head"><b>{change.deliverable}</b><span>{change.location}</span><em className={`di-nature is-${change.nature.toLowerCase()}`}>{change.natureText}</em>
      {done && view && onNavigate && <button type="button" className="link-button" data-change-link={view} onClick={() => onNavigate(view)}>{label}</button>}</div>
    {change.before && <p className="di-before" data-change-before><small>Actuellement</small>{cut(change.before)}</p>}
    {change.after && <p className="di-after" data-change-after><small>{change.nature === "ADDED" ? "Texte ajouté" : "Après validation"}</small>{cut(change.after)}</p>}
    {long && <button type="button" className="link-button" data-change-full aria-expanded={full} onClick={() => setFull(!full)}>{full ? "Réduire le texte" : "Lire le texte complet"}</button>}
  </li>;
}

export function ChangesList({ state, onNavigate, limit = 2 }) {
  const [all, setAll] = useState(false);
  if (state.loading) return <p className="di-muted" data-changes-loading>Calcul des modifications…</p>;
  if (state.error) return <p className="di-muted" role="alert">{state.error}</p>;
  const changes = state.data?.changes || [];
  if (!changes.length) return <p className="di-muted" data-changes-none>{state.data?.message}</p>;
  const shown = all ? changes : changes.slice(0, limit);
  return <>
    <ul className="di-changes" data-changes>{shown.map((c, i) => <Change key={i} change={c} onNavigate={onNavigate} done />)}</ul>
    {changes.length > limit && <button type="button" className="link-button" data-changes-more onClick={() => setAll(!all)}>{all ? "Réduire" : `Voir les ${changes.length - limit} autres modifications`}</button>}
    {state.data?.engineAvailable === false && <p className="di-muted">Le moteur de rédaction ne répond pas : les modifications du CCTP ne sont pas affichées.</p>}
  </>;
}
